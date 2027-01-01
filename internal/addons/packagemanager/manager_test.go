package packagemanager

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pjunak/ttrpg-codex/internal/addons/datacontract"
	"github.com/pjunak/ttrpg-codex/internal/addons/datalifecycle"
	"github.com/pjunak/ttrpg-codex/internal/addons/packageinspect"
	"github.com/pjunak/ttrpg-codex/internal/addons/requestcontext"
	"github.com/pjunak/ttrpg-codex/internal/addons/servicebroker"
	"github.com/pjunak/ttrpg-codex/internal/addons/workersupervisor"
	"github.com/pjunak/ttrpg-codex/internal/events"
	codexsqlite "github.com/pjunak/ttrpg-codex/internal/storage/sqlite"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/migrations"
	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
)

// Activate runs the activation step without a review, so tests can set up
// installed packages directly.
func (manager *Manager) Activate(ctx context.Context, plan ActivationPlan) (ActivationResult, error) {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	return manager.activateLocked(ctx, plan, "activated", "")
}

func TestStagePublishesContentAddressedGenerationWithoutActivation(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	packageDirectory := filepath.Join(t.TempDir(), "packages")
	manager, broker := testManager(t, db, packageDirectory, &fakeRuntimeFactory{})
	archive := writeAddonPackage(t, packageSpec{ID: "notes-addon", Version: "1.0.0"})
	generation, err := manager.Stage(context.Background(), archive)
	if err != nil {
		t.Fatal(err)
	}
	if generation.GenerationID != generation.ArchiveSHA256 || len(generation.GenerationID) != 64 {
		t.Fatalf("generation is not content addressed: %+v", generation)
	}
	if _, err := os.Stat(filepath.Join(
		packageDirectory, "notes-addon", "generations", generation.GenerationID, "root", "addon.json",
	)); err != nil {
		t.Fatalf("published generation missing: %v", err)
	}
	snapshot, err := manager.Snapshot(context.Background(), "notes-addon", 20)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.State.Revision != 0 || snapshot.State.ActiveGenerationID != "" ||
		len(snapshot.Generations) != 1 || len(snapshot.Events) != 1 || snapshot.Events[0].Kind != "staged" {
		t.Fatalf("staging changed authority or produced incomplete diagnostics: %+v", snapshot)
	}
	if snapshot.Generations[0].Name != "notes-addon" ||
		snapshot.Generations[0].Description != "Test package notes-addon." {
		t.Fatalf("generation = %+v, want the manifest name and description", snapshot.Generations[0])
	}
	providers, err := broker.ListProviders(context.Background(), "codex.notes")
	if err != nil {
		t.Fatal(err)
	}
	if len(providers) != 0 {
		t.Fatalf("staging published providers: %+v", providers)
	}
	stagedAgain, err := manager.Stage(context.Background(), archive)
	if err != nil {
		t.Fatal(err)
	}
	if stagedAgain.GenerationID != generation.GenerationID {
		t.Fatalf("idempotent stage changed generation: %+v", stagedAgain)
	}
	snapshot, err = manager.Snapshot(context.Background(), "notes-addon", 20)
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshot.Generations) != 1 || len(snapshot.Events) != 1 {
		t.Fatalf("idempotent stage duplicated durable records: %+v", snapshot)
	}
}

func TestSlowUploadLeavesTheManagerUsable(t *testing.T) {
	manager, _ := testManager(t, testDatabase(t), filepath.Join(t.TempDir(), "packages"), nil)
	body, err := os.ReadFile(writeAddonPackage(t, packageSpec{ID: "notes-addon", Version: "1.0.0"}))
	if err != nil {
		t.Fatal(err)
	}
	reader, writer := io.Pipe()
	staged := make(chan error, 1)
	go func() {
		_, err := manager.StageArchive(context.Background(), reader)
		staged <- err
	}()
	if _, err := writer.Write(body[:1]); err != nil {
		t.Fatal(err)
	}
	// The upload has begun and waits for the rest of its bytes.
	answered := make(chan error, 1)
	go func() {
		_, err := manager.InstalledAddonIDs(context.Background())
		answered <- err
	}()
	select {
	case err := <-answered:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the add-on list waited for an unfinished upload")
	}
	if _, err := writer.Write(body[1:]); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	if err := <-staged; err != nil {
		t.Fatal(err)
	}
}

func TestStageArchivePublishesUploadedBytes(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	packageDirectory := filepath.Join(t.TempDir(), "packages")
	manager, _ := testManager(t, db, packageDirectory, &fakeRuntimeFactory{})
	archive := writeAddonPackage(t, packageSpec{ID: "uploaded-addon", Version: "1.0.0"})
	body, err := os.ReadFile(archive)
	if err != nil {
		t.Fatal(err)
	}
	generation, err := manager.StageArchive(context.Background(), bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if generation.AddonID != "uploaded-addon" || generation.GenerationID != generation.ArchiveSHA256 {
		t.Fatalf("uploaded generation = %+v", generation)
	}
	if _, err := os.Stat(filepath.Join(
		packageDirectory, generation.AddonID, "generations", generation.GenerationID, "package.zip",
	)); err != nil {
		t.Fatalf("uploaded archive missing: %v", err)
	}
}

func TestDataLifecycleParticipatesInReviewActivationAndDisable(t *testing.T) {
	t.Parallel()
	database := testDatabase(t)
	manager, _ := testManager(t, database, filepath.Join(t.TempDir(), "packages"), &fakeRuntimeFactory{})
	lifecycle := &fakeDataLifecycle{issues: []datalifecycle.Issue{{
		Code: "DATA_MIGRATION_REQUIRED", Message: "notes require a reviewed migration",
	}}}
	manager.dataLifecycle = lifecycle
	generation, err := manager.Stage(context.Background(), writeAddonPackage(t, packageSpec{ID: "notes-addon", Version: "1.0.0"}))
	if err != nil {
		t.Fatal(err)
	}
	review, err := manager.PrepareActivationReview(context.Background(), "notes-addon", generation.GenerationID)
	if err != nil {
		t.Fatal(err)
	}
	if len(review.Proposal.Blockers) != 1 || review.Proposal.Blockers[0].Code != "DATA_MIGRATION_REQUIRED" {
		t.Fatalf("data blockers = %+v", review.Proposal.Blockers)
	}

	lifecycle.issues = nil
	activated, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "notes-addon", GenerationID: generation.GenerationID, ExpectedStateRevision: 0,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Disable(context.Background(), DisablePlan{
		AddonID: "notes-addon", ExpectedStateRevision: activated.State.Revision,
	}); err != nil {
		t.Fatal(err)
	}
	activationBegins, deactivationBegins, commits := lifecycle.counts()
	if activationBegins != 1 || deactivationBegins != 1 || commits != 2 {
		t.Fatalf("data lifecycle counts = activation %d, deactivation %d, commits %d", activationBegins, deactivationBegins, commits)
	}
}

func TestActivateUpdateAndRollbackUseExactReviewedGenerations(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	factory := &fakeRuntimeFactory{}
	manager, broker := testManager(t, db, filepath.Join(t.TempDir(), "packages"), factory)
	first := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	firstResult, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: first.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if firstResult.State.Revision != 1 || firstResult.State.ActiveGenerationID != first.GenerationID {
		t.Fatalf("first activation state = %+v", firstResult.State)
	}
	assertProviderGeneration(t, broker, "dnd5e.rules-engine", first.GenerationID, "3.1.0")
	assertServiceCall(t, broker, "sheet-addon", "dnd5e.rules-engine", "^3.0.0")

	second := stageServicePackage(t, manager, "engine-addon", "2.0.0", "3.2.0")
	secondResult, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: second.GenerationID,
		ExpectedStateRevision: 1, GrantedPermissionIDs: []string{"core.data.read"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if secondResult.State.Revision != 2 || secondResult.PreviousGenerationID != first.GenerationID {
		t.Fatalf("update result = %+v", secondResult)
	}
	assertProviderGeneration(t, broker, "dnd5e.rules-engine", second.GenerationID, "3.2.0")

	rollback, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: first.GenerationID,
		ExpectedStateRevision: 2, GrantedPermissionIDs: []string{"core.data.read"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if rollback.State.Revision != 3 || rollback.State.ActiveGenerationID != first.GenerationID ||
		rollback.PreviousGenerationID != second.GenerationID {
		t.Fatalf("rollback result = %+v", rollback)
	}
	assertProviderGeneration(t, broker, "dnd5e.rules-engine", first.GenerationID, "3.1.0")

	wantLog := []string{
		"start:engine-addon:" + first.GenerationID,
		"start:engine-addon:" + second.GenerationID,
		"stop:engine-addon:" + first.GenerationID,
		"start:engine-addon:" + first.GenerationID,
		"stop:engine-addon:" + second.GenerationID,
	}
	if got := factory.Log(); !reflect.DeepEqual(got, wantLog) {
		t.Fatalf("runtime handoff order =\n%v\nwant\n%v", got, wantLog)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: second.GenerationID,
		ExpectedStateRevision: 2, GrantedPermissionIDs: []string{"core.data.read"},
	}); !errors.Is(err, ErrStaleActivationPlan) {
		t.Fatalf("stale activation error = %v", err)
	}
}

func TestActivationReviewIsDurableApprovedAuthorityConsumedWithSwitch(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	manager, broker := testManager(t, db, filepath.Join(t.TempDir(), "packages"), &fakeRuntimeFactory{})
	generation := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	review, err := manager.PrepareActivationReview(context.Background(), "engine-addon", generation.GenerationID)
	if err != nil {
		t.Fatal(err)
	}
	if review.Status != ReviewPrepared || review.ProposalSHA256 == "" ||
		review.Proposal.ExpectedStateRevision != 0 || len(review.Proposal.Blockers) != 0 {
		t.Fatalf("prepared review = %+v", review)
	}
	if !reflect.DeepEqual(review.Proposal.Changes.Permissions.Added, []string{"core.data.read"}) ||
		!reflect.DeepEqual(review.Proposal.RequiredPermissionIDs, []string{"core.data.read"}) ||
		len(review.Proposal.SuggestedPermissionIDs) != 0 {
		t.Fatalf("permission review = %+v", review.Proposal)
	}
	if _, err := manager.ApproveActivationReview(context.Background(), review.ReviewID, nil); !errors.Is(err, ErrPermission) {
		t.Fatalf("missing required grant error = %v", err)
	}
	approved, err := manager.ApproveActivationReview(
		context.Background(), review.ReviewID, []string{"core.data.read"},
	)
	if err != nil {
		t.Fatal(err)
	}
	if approved.Status != ReviewApproved || approved.ApprovalSHA256 == "" || approved.ApprovedAt == nil {
		t.Fatalf("approved review = %+v", approved)
	}
	retriedApproval, err := manager.ApproveActivationReview(
		context.Background(), review.ReviewID, []string{"core.data.read"},
	)
	if err != nil || retriedApproval.ApprovalSHA256 != approved.ApprovalSHA256 {
		t.Fatalf("idempotent approval = %+v, %v", retriedApproval, err)
	}
	result, err := manager.ActivateReviewed(context.Background(), review.ReviewID)
	if err != nil {
		t.Fatal(err)
	}
	if result.ReviewID != review.ReviewID || result.State.Revision != 1 ||
		result.State.ActiveGenerationID != generation.GenerationID {
		t.Fatalf("reviewed activation result = %+v", result)
	}
	consumed, err := manager.GetActivationReview(context.Background(), review.ReviewID)
	if err != nil {
		t.Fatal(err)
	}
	if consumed.Status != ReviewConsumed || consumed.ConsumedAt == nil {
		t.Fatalf("consumed review = %+v", consumed)
	}
	retriedActivation, err := manager.ActivateReviewed(context.Background(), review.ReviewID)
	if err != nil || retriedActivation.State.Revision != result.State.Revision {
		t.Fatalf("idempotent reviewed activation = %+v, %v", retriedActivation, err)
	}
	assertProviderGeneration(t, broker, "dnd5e.rules-engine", generation.GenerationID, "3.1.0")
}

func TestActivationReviewBecomesStaleWhenStateChanges(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	manager, _ := testManager(t, db, filepath.Join(t.TempDir(), "packages"), &fakeRuntimeFactory{})
	first := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	second := stageServicePackage(t, manager, "engine-addon", "2.0.0", "3.2.0")
	review, err := manager.PrepareActivationReview(context.Background(), "engine-addon", first.GenerationID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: second.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.ApproveActivationReview(
		context.Background(), review.ReviewID, []string{"core.data.read"},
	); !errors.Is(err, ErrReviewStale) {
		t.Fatalf("stale review approval error = %v", err)
	}
}

func TestReloadKeepsGenerationHandlesValidAndDisableRevokesRouting(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	factory := &fakeRuntimeFactory{}
	manager, broker := testManager(t, db, filepath.Join(t.TempDir(), "packages"), factory)
	generation := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: generation.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	handle, err := broker.ConnectOne(context.Background(), servicebroker.Requirement{
		ConsumerAddonID: "sheet-addon", Contract: "dnd5e.rules-engine", Range: "^3.0.0",
		Cardinality: servicebroker.CardinalityOne, Selection: servicebroker.SelectionOperator,
		Scope: servicebroker.GlobalScope(),
	})
	if err != nil {
		t.Fatal(err)
	}
	reloaded, err := manager.Reload(context.Background(), "engine-addon", 1)
	if err != nil {
		t.Fatal(err)
	}
	if reloaded.State.Revision != 2 || reloaded.State.ActiveGenerationID != generation.GenerationID {
		t.Fatalf("reload result = %+v", reloaded)
	}
	result, err := broker.Call(context.Background(), handle, servicebroker.MethodCall{
		Method: "evaluate-character", Params: map[string]any{"value": 4},
		Context: servicebroker.CallContext{
			Deadline: time.Now().Add(time.Second), Actor: workerrpc.Actor{Role: "system"},
		},
	})
	if err != nil || string(result) != `{"result":8}` {
		t.Fatalf("pre-reload handle after reload = %s, %v", result, err)
	}
	disabled, err := manager.Disable(context.Background(), DisablePlan{
		AddonID: "engine-addon", ExpectedStateRevision: 2,
	})
	if err != nil {
		t.Fatal(err)
	}
	if disabled.State.Revision != 3 || disabled.State.ActiveGenerationID != "" ||
		!reflect.DeepEqual(disabled.State.GrantedPermissionIDs, []string{"core.data.read"}) {
		t.Fatalf("disable result = %+v", disabled)
	}
	if _, err := broker.Call(context.Background(), handle, servicebroker.MethodCall{
		Method: "evaluate-character", Params: map[string]any{"value": 4},
		Context: servicebroker.CallContext{
			Deadline: time.Now().Add(time.Second), Actor: workerrpc.Actor{Role: "system"},
		},
	}); !errors.Is(err, servicebroker.ErrStaleBinding) {
		t.Fatalf("disabled handle error = %v", err)
	}
	wantLog := []string{
		"start:engine-addon:" + generation.GenerationID,
		"start:engine-addon:" + generation.GenerationID,
		"stop:engine-addon:" + generation.GenerationID,
		"stop:engine-addon:" + generation.GenerationID,
	}
	if got := factory.Log(); !reflect.DeepEqual(got, wantLog) {
		t.Fatalf("reload/disable runtime order = %v, want %v", got, wantLog)
	}
	results, err := manager.Recover(context.Background())
	if err != nil || len(results) != 0 {
		t.Fatalf("disabled recovery = %+v, %v", results, err)
	}
}

func TestBrowserServiceAccessUsesExactConsumerGenerationAndBinding(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	manager, _ := testManager(t, db, filepath.Join(t.TempDir(), "packages"), &fakeRuntimeFactory{})
	provider := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: provider.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	consumer, err := manager.Stage(context.Background(), writeAddonPackage(t, packageSpec{
		ID: "sheet-addon", Version: "1.0.0", ConsumeContract: "dnd5e.rules-engine",
		UIEntry: "web/index.js",
	}))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "sheet-addon", GenerationID: consumer.GenerationID, ExpectedStateRevision: 0,
	}); err != nil {
		t.Fatal(err)
	}

	connection, err := manager.ConnectBrowserService(
		context.Background(), "sheet-addon", consumer.GenerationID,
		BrowserServiceRequest{Contract: "dnd5e.rules-engine", Range: "^3.0.0", Cardinality: "one"},
	)
	if err != nil || len(connection.Providers) != 1 {
		t.Fatalf("browser connection = %+v, %v", connection, err)
	}
	bound := connection.Providers[0]
	result, err := manager.CallBrowserService(
		context.Background(), "sheet-addon", consumer.GenerationID,
		BrowserServiceTarget{
			Contract: connection.Contract, ProviderAddonID: bound.AddonID,
			ContractVersion: bound.ContractVersion, Generation: bound.Generation,
			BindingRevision: bound.BindingRevision,
		},
		servicebroker.MethodCall{
			Method: "evaluate-character", Params: map[string]any{"value": 4},
			Context: servicebroker.CallContext{
				Deadline: time.Now().Add(time.Second), Actor: workerrpc.Actor{Role: "player", ID: "session-1"},
			},
		},
	)
	if err != nil || string(result) != `{"result":8}` {
		t.Fatalf("browser service result = %s, %v", result, err)
	}
	if _, err := manager.ConnectBrowserService(
		context.Background(), "sheet-addon", consumer.GenerationID,
		BrowserServiceRequest{Contract: "dnd5e.rules-engine", Range: "*", Cardinality: "one"},
	); !errors.Is(err, ErrServiceResolution) {
		t.Fatalf("widened browser requirement error = %v", err)
	}
	bound.BindingRevision++
	if _, err := manager.CallBrowserService(
		context.Background(), "sheet-addon", consumer.GenerationID,
		BrowserServiceTarget{
			Contract: connection.Contract, ProviderAddonID: bound.AddonID,
			ContractVersion: bound.ContractVersion, Generation: bound.Generation,
			BindingRevision: bound.BindingRevision,
		},
		servicebroker.MethodCall{Method: "evaluate-character", Params: map[string]any{"value": 4}},
	); !errors.Is(err, servicebroker.ErrStaleBinding) {
		t.Fatalf("forged browser binding error = %v", err)
	}
}

func TestDisableWorksAfterRuntimeShutdownWithoutRecovery(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	manager, _ := testManager(t, db, filepath.Join(t.TempDir(), "packages"), &fakeRuntimeFactory{})
	generation := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: generation.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	if err := manager.Shutdown(context.Background()); err != nil {
		t.Fatal(err)
	}
	disabled, err := manager.Disable(context.Background(), DisablePlan{
		AddonID: "engine-addon", ExpectedStateRevision: 1,
	})
	if err != nil {
		t.Fatal(err)
	}
	if disabled.State.ActiveGenerationID != "" || disabled.State.Revision != 2 {
		t.Fatalf("unrecovered disable result = %+v", disabled)
	}
}

func TestFailedUpdateKeepsPreviousGenerationCallable(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	factory := &fakeRuntimeFactory{failVersions: map[string]error{"2.0.0": errors.New("worker refused startup")}}
	manager, broker := testManager(t, db, filepath.Join(t.TempDir(), "packages"), factory)
	first := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: first.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	second := stageServicePackage(t, manager, "engine-addon", "2.0.0", "3.2.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: second.GenerationID,
		ExpectedStateRevision: 1, GrantedPermissionIDs: []string{"core.data.read"},
	}); !errors.Is(err, ErrActivationFailed) {
		t.Fatalf("failed update error = %v", err)
	}
	snapshot, err := manager.Snapshot(context.Background(), "engine-addon", 20)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.State.ActiveGenerationID != first.GenerationID || snapshot.State.Revision != 1 {
		t.Fatalf("failed update changed durable active pointer: %+v", snapshot.State)
	}
	assertProviderGeneration(t, broker, "dnd5e.rules-engine", first.GenerationID, "3.1.0")
	assertServiceCall(t, broker, "sheet-addon", "dnd5e.rules-engine", "^3.0.0")
	if got := factory.Log(); containsLog(got, "stop:engine-addon:"+first.GenerationID) {
		t.Fatalf("failed update stopped previous runtime: %v", got)
	}
}

func TestActivationRejectsMutatedExtractedGeneration(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	packageDirectory := filepath.Join(t.TempDir(), "packages")
	factory := &fakeRuntimeFactory{}
	manager, _ := testManager(t, db, packageDirectory, factory)
	generation := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	worker := filepath.Join(
		packageDirectory, "engine-addon", "generations", generation.GenerationID,
		"root", "worker", "windows-amd64", "addon.exe",
	)
	if err := os.WriteFile(worker, []byte("mutated worker"), 0o750); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: generation.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); !errors.Is(err, ErrInvalidPackage) {
		t.Fatalf("mutated generation activation error = %v", err)
	}
	if got := factory.Log(); len(got) != 0 {
		t.Fatalf("mutated generation started a runtime: %v", got)
	}
}

func TestRecoveryStartsRequiredProvidersBeforeConsumers(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	packageDirectory := filepath.Join(t.TempDir(), "packages")
	initialFactory := &fakeRuntimeFactory{}
	manager, _ := testManager(t, db, packageDirectory, initialFactory)
	provider := stageServicePackage(t, manager, "z-provider", "1.0.0", "3.1.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "z-provider", GenerationID: provider.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	consumer := stageConsumerPackage(t, manager, "a-consumer", "1.0.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "a-consumer", GenerationID: consumer.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{},
	}); err != nil {
		t.Fatal(err)
	}
	if err := manager.Shutdown(context.Background()); err != nil {
		t.Fatal(err)
	}

	recoveryFactory := &fakeRuntimeFactory{}
	recovered, broker := testManager(t, db, packageDirectory, recoveryFactory)
	results, err := recovered.Recover(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 2 || !results[0].Recovered || !results[1].Recovered {
		t.Fatalf("recovery results = %+v", results)
	}
	wantStarts := []string{
		"start:z-provider:" + provider.GenerationID,
		"start:a-consumer:" + consumer.GenerationID,
	}
	if got := recoveryFactory.Log(); !reflect.DeepEqual(got, wantStarts) {
		t.Fatalf("recovery order = %v, want %v", got, wantStarts)
	}
	specs := recoveryFactory.Specs()
	if len(specs) != 2 || len(specs[1].BoundServices) != 1 || specs[1].BoundServices[0].ProviderAddonID != "z-provider" {
		t.Fatalf("consumer recovered without exact service handle: %+v", specs)
	}
	assertProviderGeneration(t, broker, "dnd5e.rules-engine", provider.GenerationID, "3.1.0")
}

func TestRecoveryPrefersAvailableOptionalProvider(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	packageDirectory := filepath.Join(t.TempDir(), "packages")
	manager, _ := testManager(t, db, packageDirectory, &fakeRuntimeFactory{})
	provider := stageServicePackage(t, manager, "z-provider", "1.0.0", "3.1.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "z-provider", GenerationID: provider.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	archive := writeAddonPackage(t, packageSpec{
		ID: "a-consumer", Version: "1.0.0", ConsumeContract: "dnd5e.rules-engine",
		OptionalConsume: true, Worker: true,
	})
	consumer, err := manager.Stage(context.Background(), archive)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "a-consumer", GenerationID: consumer.GenerationID, ExpectedStateRevision: 0,
	}); err != nil {
		t.Fatal(err)
	}
	if err := manager.Shutdown(context.Background()); err != nil {
		t.Fatal(err)
	}

	factory := &fakeRuntimeFactory{}
	recovered, _ := testManager(t, db, packageDirectory, factory)
	results, err := recovered.Recover(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 2 || !results[0].Recovered || !results[1].Recovered {
		t.Fatalf("recovery results = %+v", results)
	}
	wantStarts := []string{
		"start:z-provider:" + provider.GenerationID,
		"start:a-consumer:" + consumer.GenerationID,
	}
	if got := factory.Log(); !reflect.DeepEqual(got, wantStarts) {
		t.Fatalf("optional recovery order = %v, want %v", got, wantStarts)
	}
	if specs := factory.Specs(); len(specs) != 2 || len(specs[1].BoundServices) != 1 {
		t.Fatalf("optional consumer did not bind available provider: %+v", specs)
	}
}

func TestRecoveryAllowsOptionalConsumerAfterProviderFailure(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	packageDirectory := filepath.Join(t.TempDir(), "packages")
	manager, _ := testManager(t, db, packageDirectory, &fakeRuntimeFactory{})
	provider := stageServicePackage(t, manager, "z-provider", "1.0.0", "3.1.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "z-provider", GenerationID: provider.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	archive := writeAddonPackage(t, packageSpec{
		ID: "a-consumer", Version: "1.0.0", ConsumeContract: "dnd5e.rules-engine",
		OptionalConsume: true, Worker: true,
	})
	consumer, err := manager.Stage(context.Background(), archive)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "a-consumer", GenerationID: consumer.GenerationID, ExpectedStateRevision: 0,
	}); err != nil {
		t.Fatal(err)
	}
	if err := manager.Shutdown(context.Background()); err != nil {
		t.Fatal(err)
	}
	providerWorker := filepath.Join(
		packageDirectory, "z-provider", "generations", provider.GenerationID,
		"root", "worker", "windows-amd64", "addon.exe",
	)
	if err := os.WriteFile(providerWorker, []byte("corrupt provider"), 0o750); err != nil {
		t.Fatal(err)
	}

	factory := &fakeRuntimeFactory{}
	recovered, _ := testManager(t, db, packageDirectory, factory)
	results, err := recovered.Recover(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 2 || !results[0].Recovered || results[1].Recovered {
		t.Fatalf("recovery results = %+v", results)
	}
	wantLog := []string{"start:a-consumer:" + consumer.GenerationID}
	if got := factory.Log(); !reflect.DeepEqual(got, wantLog) {
		t.Fatalf("standalone recovery log = %v, want %v", got, wantLog)
	}
	if specs := factory.Specs(); len(specs) != 1 || len(specs[0].BoundServices) != 0 {
		t.Fatalf("optional consumer retained failed provider binding: %+v", specs)
	}
}

func TestProviderUpdateRequiresCoordinatedConsumerRestart(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	factory := &fakeRuntimeFactory{}
	manager, broker := testManager(t, db, filepath.Join(t.TempDir(), "packages"), factory)
	provider := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: provider.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	consumer := stageConsumerPackage(t, manager, "sheet-addon", "1.0.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "sheet-addon", GenerationID: consumer.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{},
	}); err != nil {
		t.Fatal(err)
	}
	next := stageServicePackage(t, manager, "engine-addon", "2.0.0", "3.2.0")
	review, err := manager.PrepareActivationReview(context.Background(), "engine-addon", next.GenerationID)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(review.Proposal.AffectedAddonIDs, []string{"sheet-addon"}) ||
		!reflect.DeepEqual(review.Proposal.RestartedAddonIDs, []string{"engine-addon", "sheet-addon"}) ||
		len(review.Proposal.Blockers) != 0 {
		t.Fatalf("dependent activation review = %+v", review.Proposal)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: next.GenerationID,
		ExpectedStateRevision: 1, GrantedPermissionIDs: []string{"core.data.read"},
	}); !errors.Is(err, ErrActivationCohort) {
		t.Fatalf("provider update error = %v", err)
	}
	assertProviderGeneration(t, broker, "dnd5e.rules-engine", provider.GenerationID, "3.1.0")
	if _, err := manager.ApproveActivationReview(
		context.Background(), review.ReviewID, []string{"core.data.read"},
	); err != nil {
		t.Fatal(err)
	}
	result, err := manager.ActivateReviewed(context.Background(), review.ReviewID)
	if err != nil {
		t.Fatal(err)
	}
	if result.State.ActiveGenerationID != next.GenerationID || result.State.Revision != 2 ||
		!reflect.DeepEqual(result.RestartedAddonIDs, []string{"engine-addon", "sheet-addon"}) ||
		len(result.RecoveryResults) != 2 || !result.RecoveryResults[0].Recovered || !result.RecoveryResults[1].Recovered {
		t.Fatalf("coordinated activation result = %+v", result)
	}
	assertProviderGeneration(t, broker, "dnd5e.rules-engine", next.GenerationID, "3.2.0")
	assertServiceCall(t, broker, "external-consumer", "dnd5e.rules-engine", "^3.0.0")
	wantLog := []string{
		"start:engine-addon:" + provider.GenerationID,
		"start:sheet-addon:" + consumer.GenerationID,
		"stop:sheet-addon:" + consumer.GenerationID,
		"stop:engine-addon:" + provider.GenerationID,
		"start:engine-addon:" + next.GenerationID,
		"start:sheet-addon:" + consumer.GenerationID,
	}
	if got := factory.Log(); !reflect.DeepEqual(got, wantLog) {
		t.Fatalf("cold cohort order = %v, want %v", got, wantLog)
	}
	specs := factory.Specs()
	if len(specs) != 4 || len(specs[3].BoundServices) != 1 ||
		specs[3].BoundServices[0].Generation != next.GenerationID {
		t.Fatalf("consumer was not rebound to target generation: %+v", specs)
	}
}

func TestActivationReviewBlocksIncompatibleDependentService(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	manager, broker := testManager(t, db, filepath.Join(t.TempDir(), "packages"), &fakeRuntimeFactory{})
	provider := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: provider.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	consumer := stageConsumerPackage(t, manager, "sheet-addon", "1.0.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "sheet-addon", GenerationID: consumer.GenerationID, ExpectedStateRevision: 0,
	}); err != nil {
		t.Fatal(err)
	}
	incompatible := stageServicePackage(t, manager, "engine-addon", "2.0.0", "4.0.0")
	review, err := manager.PrepareActivationReview(context.Background(), "engine-addon", incompatible.GenerationID)
	if err != nil {
		t.Fatal(err)
	}
	if len(review.Proposal.Blockers) != 1 || review.Proposal.Blockers[0].Code != "DEPENDENT_INCOMPATIBLE" {
		t.Fatalf("incompatible review blockers = %+v", review.Proposal.Blockers)
	}
	if _, err := manager.ApproveActivationReview(
		context.Background(), review.ReviewID, []string{"core.data.read"},
	); !errors.Is(err, ErrReviewBlocked) {
		t.Fatalf("incompatible approval error = %v", err)
	}
	assertProviderGeneration(t, broker, "dnd5e.rules-engine", provider.GenerationID, "3.1.0")
}

func TestActivationReviewBlocksIncompatibleIdentityDependent(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	manager, _ := testManager(t, db, filepath.Join(t.TempDir(), "packages"), &fakeRuntimeFactory{})
	providerArchive := writeAddonPackage(t, packageSpec{ID: "engine-addon", Version: "1.0.0", Worker: true})
	provider, err := manager.Stage(context.Background(), providerArchive)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: provider.GenerationID, ExpectedStateRevision: 0,
	}); err != nil {
		t.Fatal(err)
	}
	consumerArchive := writeAddonPackage(t, packageSpec{
		ID: "sheet-addon", Version: "1.0.0", Worker: true,
		DependencyID: "engine-addon", DependencyRange: "^1.0.0",
	})
	consumer, err := manager.Stage(context.Background(), consumerArchive)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "sheet-addon", GenerationID: consumer.GenerationID, ExpectedStateRevision: 0,
	}); err != nil {
		t.Fatal(err)
	}
	targetArchive := writeAddonPackage(t, packageSpec{ID: "engine-addon", Version: "2.0.0", Worker: true})
	target, err := manager.Stage(context.Background(), targetArchive)
	if err != nil {
		t.Fatal(err)
	}
	review, err := manager.PrepareActivationReview(context.Background(), "engine-addon", target.GenerationID)
	if err != nil {
		t.Fatal(err)
	}
	if len(review.Proposal.Blockers) != 1 || review.Proposal.Blockers[0].Code != "DEPENDENT_INCOMPATIBLE" {
		t.Fatalf("identity dependency blockers = %+v", review.Proposal.Blockers)
	}
}

func TestCohortRecoveryFailureKeepsReviewedDurableSelection(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	factory := &fakeRuntimeFactory{}
	manager, _ := testManager(t, db, filepath.Join(t.TempDir(), "packages"), factory)
	if err := manager.ConfigurePackageRetention(context.Background(), true); err != nil {
		t.Fatal(err)
	}
	provider := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: provider.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	consumer := stageConsumerPackage(t, manager, "sheet-addon", "1.0.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "sheet-addon", GenerationID: consumer.GenerationID, ExpectedStateRevision: 0,
	}); err != nil {
		t.Fatal(err)
	}
	target := stageServicePackage(t, manager, "engine-addon", "2.0.0", "3.2.0")
	review, err := manager.PrepareActivationReview(context.Background(), "engine-addon", target.GenerationID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.ApproveActivationReview(
		context.Background(), review.ReviewID, []string{"core.data.read"},
	); err != nil {
		t.Fatal(err)
	}
	factory.failVersions = map[string]error{"2.0.0": errors.New("target worker failed after commit")}
	result, err := manager.ActivateReviewed(context.Background(), review.ReviewID)
	if err != nil {
		t.Fatal(err)
	}
	if result.State.ActiveGenerationID != target.GenerationID || result.State.Revision != 2 ||
		len(result.RecoveryResults) != 2 || result.RecoveryResults[0].Recovered || result.RecoveryResults[1].Recovered {
		t.Fatalf("degraded cohort result = %+v", result)
	}
	snapshot, err := manager.Snapshot(context.Background(), "engine-addon", 10)
	if err != nil || len(snapshot.Generations) != 2 {
		t.Fatal("degraded cohort lost fallback files", err, snapshot)
	}
	consumed, err := manager.GetActivationReview(context.Background(), review.ReviewID)
	if err != nil {
		t.Fatal(err)
	}
	if consumed.Status != ReviewConsumed {
		t.Fatalf("review status = %s", consumed.Status)
	}
}

func TestBrowserGraphProjectsRecoveredUIGenerationsAndChangesOnReload(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	manager, _ := testManager(t, db, filepath.Join(t.TempDir(), "packages"), &fakeRuntimeFactory{})
	publisher := &recordingEventPublisher{}
	manager.eventPublisher = publisher
	manager.capabilities["ui.contributions"] = struct{}{}
	providerArchive := writeAddonPackage(t, packageSpec{
		ID: "rules-addon", Version: "1.0.0", UIEntry: "web/rules.js",
		UIStyles: []string{"web/theme.css", "web/rules.css"}, Permission: true,
		OptionalCapabilities: []string{"ui.unavailable", "ui.contributions"},
		Contributions: []map[string]any{
			{
				"id": "planner.route", "surface": "route", "label": "Story Planner",
				"roles": []string{"player", "dm"}, "order": 200,
				"requires": []string{"ui.contributions"}, "config": map[string]any{"path": "planner"},
			},
			{
				"id": "unavailable.route", "surface": "route", "label": "Unavailable",
				"requires": []string{"ui.unavailable"}, "config": map[string]any{"path": "unavailable"},
			},
		},
	})
	provider, err := manager.Stage(context.Background(), providerArchive)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "rules-addon", GenerationID: provider.GenerationID, ExpectedStateRevision: 0,
		GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	consumerArchive := writeAddonPackage(t, packageSpec{
		ID: "character-sheets", Version: "1.0.0", UIEntry: "web/sheets.js",
		DependencyID: "rules-addon", DependencyRange: "^1.0.0",
	})
	consumer, err := manager.Stage(context.Background(), consumerArchive)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "character-sheets", GenerationID: consumer.GenerationID, ExpectedStateRevision: 0,
	}); err != nil {
		t.Fatal(err)
	}

	graph, err := manager.BrowserGraph(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if graph.ContractVersion != BrowserGraphContractVersion ||
		len(graph.GraphRevision) != 64 || len(graph.Addons) != 2 {
		t.Fatalf("browser graph = %+v", graph)
	}
	if len(publisher.publications) != 2 ||
		publisher.publications[1].Revision != graph.GraphRevision ||
		publisher.publications[1].Topic != "browser-addons-changed" {
		t.Fatalf("activation publications = %+v", publisher.publications)
	}
	if graph.Addons[0].AddonID != "character-sheets" ||
		graph.Addons[0].AddonName != "character-sheets" ||
		!reflect.DeepEqual(graph.Addons[0].Dependencies, []string{"rules-addon"}) {
		t.Fatalf("consumer browser generation = %+v", graph.Addons[0])
	}
	wantEntry := "/api/addons/rules-addon/generations/" + provider.GenerationID + "/assets/web/rules.js"
	wantStyles := []string{
		"/api/addons/rules-addon/generations/" + provider.GenerationID + "/assets/web/rules.css",
		"/api/addons/rules-addon/generations/" + provider.GenerationID + "/assets/web/theme.css",
	}
	if graph.Addons[1].EntryURL != wantEntry || !reflect.DeepEqual(graph.Addons[1].StyleURLs, wantStyles) {
		t.Fatalf("provider browser generation = %+v", graph.Addons[1])
	}
	providerBrowser := graph.Addons[1]
	if !reflect.DeepEqual(providerBrowser.Capabilities, []string{"ui.contributions"}) ||
		!reflect.DeepEqual(providerBrowser.Permissions, []BrowserPermission{{
			ID: "core.data.read", Resources: []string{"characters"},
		}}) || len(providerBrowser.Contributions) != 1 {
		t.Fatalf("provider browser authority = %+v", providerBrowser)
	}
	contribution := providerBrowser.Contributions[0]
	if contribution.ID != "planner.route" || contribution.Surface != "route" ||
		contribution.Label != "Story Planner" || contribution.Order != 200 ||
		!reflect.DeepEqual(contribution.Roles, []string{"dm", "player"}) ||
		!reflect.DeepEqual(contribution.Requires, []string{"ui.contributions"}) ||
		contribution.Config["path"] != "planner" {
		t.Fatalf("projected contribution = %+v", contribution)
	}
	if _, err := manager.Reload(context.Background(), "rules-addon", 1); err != nil {
		t.Fatal(err)
	}
	reloaded, err := manager.BrowserGraph(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if reloaded.GraphRevision == graph.GraphRevision || !reflect.DeepEqual(reloaded.Addons, graph.Addons) {
		t.Fatalf("reload graph = %+v, previous = %+v", reloaded, graph)
	}
	if len(publisher.publications) != 3 ||
		publisher.publications[2].Revision != reloaded.GraphRevision ||
		publisher.publications[2].ResourceID != "rules-addon" {
		t.Fatalf("reload publications = %+v", publisher.publications)
	}
	if err := manager.Shutdown(context.Background()); err != nil {
		t.Fatal(err)
	}
	stopped, err := manager.BrowserGraph(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(stopped.Addons) != 0 || stopped.GraphRevision == reloaded.GraphRevision {
		t.Fatalf("stopped graph = %+v", stopped)
	}
}

type recordingEventPublisher struct {
	publications []events.Publication
	err          error
}

func (publisher *recordingEventPublisher) Publish(
	_ context.Context,
	publication events.Publication,
) (events.Event, error) {
	if publisher.err != nil {
		return events.Event{}, publisher.err
	}
	publisher.publications = append(publisher.publications, publication)
	return events.Event{Sequence: int64(len(publisher.publications))}, nil
}

func TestOpenBrowserAssetRequiresExactRecoveredGenerationAndVerifiedWebFile(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	packageDirectory := filepath.Join(t.TempDir(), "packages")
	manager, _ := testManager(t, db, packageDirectory, &fakeRuntimeFactory{})
	archive := writeAddonPackage(t, packageSpec{
		ID: "browser-addon", Version: "1.0.0", UIEntry: "web/index.js",
		ExtraFiles: map[string][]byte{
			"web/chunk.js":         []byte("export const answer = 42;\n"),
			"content/private.json": []byte(`{"dm":"not a browser asset"}`),
		},
	})
	generation, err := manager.Stage(context.Background(), archive)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "browser-addon", GenerationID: generation.GenerationID, ExpectedStateRevision: 0,
	}); err != nil {
		t.Fatal(err)
	}

	asset, err := manager.OpenBrowserAsset(
		context.Background(), "browser-addon", generation.GenerationID, "web/chunk.js",
	)
	if err != nil {
		t.Fatal(err)
	}
	body, readErr := io.ReadAll(asset.Content)
	closeErr := asset.Content.Close()
	if readErr != nil || closeErr != nil {
		t.Fatalf("read/close browser asset: %v / %v", readErr, closeErr)
	}
	digest := sha256.Sum256(body)
	if string(body) != "export const answer = 42;\n" || asset.Path != "web/chunk.js" ||
		asset.Bytes != uint64(len(body)) || asset.SHA256 != hex.EncodeToString(digest[:]) {
		t.Fatalf("browser asset = %+v, body = %q", asset, body)
	}

	for _, request := range []struct {
		generationID string
		path         string
	}{
		{generation.GenerationID, "content/private.json"},
		{generation.GenerationID, "web/missing.js"},
		{generation.GenerationID, "web/../addon.json"},
		{strings.Repeat("0", 64), "web/chunk.js"},
	} {
		if _, err := manager.OpenBrowserAsset(
			context.Background(), "browser-addon", request.generationID, request.path,
		); !errors.Is(err, ErrBrowserAssetNotFound) {
			t.Fatalf("open generation %q path %q error = %v", request.generationID, request.path, err)
		}
	}

	chunkPath := filepath.Join(
		packageDirectory, "browser-addon", "generations", generation.GenerationID, "root", "web", "chunk.js",
	)
	if err := os.WriteFile(chunkPath, []byte("corrupt"), 0o640); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.OpenBrowserAsset(
		context.Background(), "browser-addon", generation.GenerationID, "web/chunk.js",
	); !errors.Is(err, ErrInvalidPackage) {
		t.Fatalf("corrupt browser asset error = %v", err)
	}
	if _, err := manager.Disable(context.Background(), DisablePlan{
		AddonID: "browser-addon", ExpectedStateRevision: 1,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.OpenBrowserAsset(
		context.Background(), "browser-addon", generation.GenerationID, "web/index.js",
	); !errors.Is(err, ErrBrowserAssetNotFound) {
		t.Fatalf("disabled browser asset error = %v", err)
	}
}

func TestBrowserGraphIndexesEveryActiveAddonsCatalogs(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	manager, _ := testManager(t, db, filepath.Join(t.TempDir(), "packages"), &fakeRuntimeFactory{})
	activate := func(spec packageSpec) Generation {
		t.Helper()
		generation, err := manager.Stage(context.Background(), writeAddonPackage(t, spec))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := manager.Activate(context.Background(), ActivationPlan{
			AddonID: spec.ID, GenerationID: generation.GenerationID, ExpectedStateRevision: 0,
		}); err != nil {
			t.Fatal(err)
		}
		return generation
	}
	catalog := func(locale, title string) []byte {
		return []byte(`{"contractVersion":"message-catalog.v1","locale":"` + locale +
			`","sections":{"main":{"main.title":"` + title + `"}}}`)
	}
	browser := activate(packageSpec{
		ID: "browser-addon", Version: "1.0.0", UIEntry: "web/index.js",
		Locales: map[string]string{"en": "locales/en.json", "cs": "locales/cs.json"},
		ExtraFiles: map[string][]byte{
			"locales/en.json": catalog("en", "Planner"),
			"locales/cs.json": catalog("cs", "Plánovač"),
		},
	})
	headless := activate(packageSpec{ID: "headless-addon", Version: "1.0.0"})

	graph, err := manager.BrowserGraph(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(graph.Addons) != 1 || len(graph.Catalogs) != 2 {
		t.Fatalf("graph addons %d, catalogs %+v", len(graph.Addons), graph.Catalogs)
	}
	ui, worker := graph.Catalogs[0], graph.Catalogs[1]
	if ui.AddonID != "browser-addon" || ui.GenerationID != browser.GenerationID || len(ui.Locales) != 2 ||
		ui.Locales[0].Locale != "en" || ui.Locales[1].Locale != "cs" || ui.Locales[1].Source != "package" ||
		ui.Locales[0].Messages != 3 || ui.Locales[1].Messages != 1 || len(ui.Locales[1].Issues) != 0 {
		t.Fatalf("browser add-on catalogs = %+v", ui)
	}
	if worker.AddonID != "headless-addon" || len(worker.Locales) != 1 || worker.Locales[0].Messages != 2 {
		t.Fatalf("headless add-on catalogs = %+v", worker)
	}
	czech := ui.Locales[1]
	if czech.URL != "/api/addons/browser-addon/generations/"+browser.GenerationID+"/locales/cs/"+czech.SHA256 {
		t.Fatalf("catalog url = %q", czech.URL)
	}
	opened, err := manager.OpenLocaleCatalog(context.Background(), "browser-addon", browser.GenerationID, "cs", czech.SHA256)
	if err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256(opened.Body)
	if hex.EncodeToString(digest[:]) != czech.SHA256 || !strings.Contains(string(opened.Body), "Plánovač") {
		t.Fatalf("opened catalog = %s", opened.Body)
	}
	for _, request := range [][4]string{
		{"browser-addon", browser.GenerationID, "en", czech.SHA256},
		{"browser-addon", headless.GenerationID, "cs", czech.SHA256},
		{"missing-addon", browser.GenerationID, "cs", czech.SHA256},
	} {
		if _, err := manager.OpenLocaleCatalog(context.Background(), request[0], request[1], request[2], request[3]); !errors.Is(err, ErrLocaleCatalogNotFound) {
			t.Fatalf("open %v error = %v", request, err)
		}
	}
}

func TestStagedPackagesManifestTranslationsReachReviewAndSnapshot(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	manager, _ := testManager(t, db, filepath.Join(t.TempDir(), "packages"), &fakeRuntimeFactory{})
	generation, err := manager.Stage(context.Background(), writeAddonPackage(t, packageSpec{
		ID: "planner-addon", Version: "1.0.0", Permission: true,
		Locales: map[string]string{"en": "locales/en.json", "cs": "locales/cs.json"},
		ExtraFiles: map[string][]byte{
			"locales/en.json": []byte(`{"contractVersion":"message-catalog.v1","locale":"en","sections":{"main":{"main.title":"Planner"}}}`),
			"locales/cs.json": []byte(`{"contractVersion":"message-catalog.v1","locale":"cs","sections":{
				"manifest":{"manifest.name":"Plánovač","manifest.permission.core.data.read.reason":"Čte postavy."},
				"main":{"main.title":"Plánovač"}}}`),
		},
	}))
	if err != nil {
		t.Fatal(err)
	}
	review, err := manager.PrepareActivationReview(context.Background(), "planner-addon", generation.GenerationID)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]map[string]string{"cs": {
		"manifest.name": "Plánovač", "manifest.permission.core.data.read.reason": "Čte postavy.",
	}}
	if !reflect.DeepEqual(review.Proposal.TargetManifestTexts, want) {
		t.Fatalf("review manifest texts = %+v", review.Proposal.TargetManifestTexts)
	}
	stored, err := manager.GetActivationReview(context.Background(), review.ReviewID)
	if err != nil || !reflect.DeepEqual(stored.Proposal.TargetManifestTexts, want) {
		t.Fatalf("stored review = %+v, %v", stored.Proposal.TargetManifestTexts, err)
	}
	// An inactive generation's texts come from its stored archive.
	snapshot, err := manager.Snapshot(context.Background(), "planner-addon", 0)
	if err != nil || len(snapshot.Generations) != 1 || !reflect.DeepEqual(snapshot.Generations[0].ManifestTexts, want) {
		t.Fatalf("inactive snapshot = %+v, %v", snapshot.Generations, err)
	}
	// The texts come from the immutable package, so approval's recheck sees the same proposal.
	if _, err := manager.ApproveActivationReview(context.Background(), review.ReviewID, []string{"core.data.read"}); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.ActivateReviewed(context.Background(), review.ReviewID); err != nil {
		t.Fatal(err)
	}
	manager.manifestTexts = map[string]map[string]map[string]string{}
	snapshot, err = manager.Snapshot(context.Background(), "planner-addon", 0)
	if err != nil || !reflect.DeepEqual(snapshot.Generations[0].ManifestTexts, want) {
		t.Fatalf("active snapshot = %+v, %v", snapshot.Generations, err)
	}

	english := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	untranslated, err := manager.PrepareActivationReview(context.Background(), "engine-addon", english.GenerationID)
	if err != nil || untranslated.Proposal.TargetManifestTexts != nil {
		t.Fatalf("untranslated review texts = %+v, %v", untranslated.Proposal.TargetManifestTexts, err)
	}
}

func TestRecoveryNeverFallsBackFromCorruptActiveGeneration(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	packageDirectory := filepath.Join(t.TempDir(), "packages")
	manager, _ := testManager(t, db, packageDirectory, &fakeRuntimeFactory{})
	first := stageServicePackage(t, manager, "engine-addon", "1.0.0", "3.1.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: first.GenerationID,
		ExpectedStateRevision: 0, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	second := stageServicePackage(t, manager, "engine-addon", "2.0.0", "3.2.0")
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: second.GenerationID,
		ExpectedStateRevision: 1, GrantedPermissionIDs: []string{"core.data.read"},
	}); err != nil {
		t.Fatal(err)
	}
	if err := manager.Shutdown(context.Background()); err != nil {
		t.Fatal(err)
	}
	worker := filepath.Join(
		packageDirectory, "engine-addon", "generations", second.GenerationID,
		"root", "worker", "windows-amd64", "addon.exe",
	)
	if err := os.WriteFile(worker, []byte("corrupt active worker"), 0o750); err != nil {
		t.Fatal(err)
	}

	factory := &fakeRuntimeFactory{}
	recovered, _ := testManager(t, db, packageDirectory, factory)
	results, err := recovered.Recover(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 1 || results[0].Recovered || results[0].GenerationID != second.GenerationID || results[0].Error == "" {
		t.Fatalf("recovery result = %+v", results)
	}
	if got := factory.Log(); len(got) != 0 {
		t.Fatalf("recovery silently started another generation: %v", got)
	}
	snapshot, err := recovered.Snapshot(context.Background(), "engine-addon", 20)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.State.ActiveGenerationID != second.GenerationID || snapshot.State.Revision != 2 {
		t.Fatalf("recovery rewrote durable active generation: %+v", snapshot.State)
	}
}

func TestOptionalServiceAggregatorDoesNotBindItself(t *testing.T) {
	t.Parallel()

	db := testDatabase(t)
	factory := &fakeRuntimeFactory{}
	manager, _ := testManager(t, db, filepath.Join(t.TempDir(), "packages"), factory)
	archive := writeAddonPackage(t, packageSpec{
		ID: "engine-addon", Version: "1.0.0", Contract: "dnd5e.rules-engine",
		ContractVersion: "3.1.0", ConsumeContract: "dnd5e.rules-engine",
		OptionalConsume: true, Worker: true,
	})
	generation, err := manager.Stage(context.Background(), archive)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "engine-addon", GenerationID: generation.GenerationID, ExpectedStateRevision: 0,
	}); err != nil {
		t.Fatal(err)
	}
	if specs := factory.Specs(); len(specs) != 1 || len(specs[0].BoundServices) != 0 {
		t.Fatalf("aggregator bound its own provider: %+v", specs)
	}
}

func TestContentServiceActivatesWithoutAWorkerAndRoutesThroughBroker(t *testing.T) {
	t.Parallel()
	db := testDatabase(t)
	manager, broker := testManager(t, db, filepath.Join(t.TempDir(), "packages"), &fakeRuntimeFactory{})
	archive := writeAddonPackage(t, packageSpec{
		ID: "compendium", Version: "1.0.0", Contract: "dnd5e.rules-data",
		ContractVersion: "3.0.0", ContentService: true,
	})
	generation, err := manager.Stage(context.Background(), archive)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(context.Background(), ActivationPlan{
		AddonID: "compendium", GenerationID: generation.GenerationID, ExpectedStateRevision: 0,
	}); err != nil {
		t.Fatal(err)
	}
	assertProviderGeneration(t, broker, "dnd5e.rules-data", generation.GenerationID, "3.0.0")
	handle, err := broker.ConnectOne(context.Background(), servicebroker.Requirement{
		ConsumerAddonID: "engine", Contract: "dnd5e.rules-data", Range: "^3.0.0",
		Cardinality: servicebroker.CardinalityOne, Selection: servicebroker.SelectionOperator,
		Scope: servicebroker.GlobalScope(),
	})
	if err != nil {
		t.Fatal(err)
	}
	result, err := broker.Call(context.Background(), handle, servicebroker.MethodCall{
		Method: "catalog", Params: map[string]any{},
		Context: servicebroker.CallContext{
			CorrelationID: "content-integration", Deadline: time.Now().Add(time.Second),
			Actor: workerrpc.Actor{Role: "system", ID: "host"},
		},
	})
	if err != nil || !strings.Contains(string(result), `"contractVersion":"content-catalog.v1"`) ||
		!strings.Contains(string(result), `"recordCount":1`) {
		t.Fatalf("content service result = %s, %v", result, err)
	}
}

type packageSpec struct {
	Collections          []map[string]any
	ID                   string
	Version              string
	Contract             string
	ContractVersion      string
	ConsumeContract      string
	OptionalConsume      bool
	DependencyID         string
	DependencyRange      string
	UIEntry              string
	UIStyles             []string
	RequiredCapabilities []string
	OptionalCapabilities []string
	Contributions        []map[string]any
	ExtraFiles           map[string][]byte
	Worker               bool
	Permission           bool
	ContentService       bool
	Rules                *packageinspect.RulesDeclaration
	ContentGroups        *packageinspect.ContentGroups
	Locales              map[string]string
}

func stageServicePackage(t *testing.T, manager *Manager, addonID, version, contractVersion string) Generation {
	t.Helper()
	archive := writeAddonPackage(t, packageSpec{
		ID: addonID, Version: version, Contract: "dnd5e.rules-engine",
		ContractVersion: contractVersion, Worker: true, Permission: true,
	})
	generation, err := manager.Stage(context.Background(), archive)
	if err != nil {
		t.Fatal(err)
	}
	return generation
}

func stageConsumerPackage(t *testing.T, manager *Manager, addonID, version string) Generation {
	t.Helper()
	archive := writeAddonPackage(t, packageSpec{
		ID: addonID, Version: version, ConsumeContract: "dnd5e.rules-engine", Worker: true,
	})
	generation, err := manager.Stage(context.Background(), archive)
	if err != nil {
		t.Fatal(err)
	}
	return generation
}

func writeAddonPackage(t *testing.T, spec packageSpec) string {
	t.Helper()
	manifest := map[string]any{
		"packageFormat": 1,
		"id":            spec.ID,
		"name":          spec.ID,
		"version":       spec.Version,
		"description":   "Test package " + spec.ID + ".",
		"compatibility": map[string]any{
			"host": ">=2.0.0 <3.0.0", "addonApi": "^3.0.0",
		},
		"capabilities": map[string]any{
			"required": append([]string{}, spec.RequiredCapabilities...),
			"optional": append([]string{}, spec.OptionalCapabilities...),
		},
		"permissions": []any{},
	}
	files := make(map[string][]byte)
	if len(spec.Collections) > 0 {
		manifest["collections"] = spec.Collections
	}
	if spec.Locales != nil {
		manifest["locales"] = spec.Locales
	}
	if spec.Permission {
		manifest["permissions"] = []any{map[string]any{
			"id": "core.data.read", "resources": []string{"characters"}, "reason": "Evaluate character state.",
		}}
	}
	if spec.DependencyID != "" {
		manifest["dependencies"] = []any{map[string]any{
			"id": spec.DependencyID, "range": spec.DependencyRange, "required": true,
		}}
	}
	runtime := map[string]any{}
	if spec.Worker {
		manifest["compatibility"].(map[string]any)["workerProtocol"] = "^1.0.0"
		required := manifest["capabilities"].(map[string]any)["required"].([]string)
		manifest["capabilities"].(map[string]any)["required"] = append(required, "worker.native")
		runtime["worker"] = map[string]any{
			"type": "native", "protocol": "^1.0.0",
			"entrypoints": map[string]any{"windows-amd64": "worker/windows-amd64/addon.exe"},
		}
		files["worker/windows-amd64/addon.exe"] = []byte("test worker")
	}
	if spec.UIEntry != "" {
		ui := map[string]any{"mode": "integrated", "entry": spec.UIEntry}
		if len(spec.UIStyles) != 0 {
			ui["styles"] = spec.UIStyles
		}
		runtime["ui"] = ui
		files[spec.UIEntry] = []byte("export function activate() {}")
		for _, style := range spec.UIStyles {
			files[style] = []byte(":host {}")
		}
	}
	if len(runtime) != 0 {
		manifest["runtime"] = runtime
	}
	if len(spec.Contributions) != 0 {
		manifest["contributions"] = spec.Contributions
	}
	for name, body := range spec.ExtraFiles {
		files[name] = append([]byte(nil), body...)
	}
	services := map[string]any{}
	if spec.Contract != "" {
		transport := "worker"
		serviceDocument := "contracts/engine.service.json"
		methodName := "evaluate-character"
		requestSchema := []byte(`{"type":"object","required":["value"],"properties":{"value":{"type":"integer"}}}`)
		responseSchema := []byte(`{"type":"object","required":["result"],"properties":{"result":{"type":"integer"}}}`)
		if spec.ContentService {
			transport = "content"
			serviceDocument = "contracts/content.service.json"
			methodName = "catalog"
			requestSchema = []byte(`{"type":"object","additionalProperties":false}`)
			responseSchema = []byte(`{
				"type":"object","required":["contractVersion","sets"],
				"properties":{"contractVersion":{"const":"content-catalog.v1"},"sets":{"type":"array"}}
			}`)
			manifest["content"] = []any{map[string]any{
				"id": "rules", "root": "content/rules", "schema": "contracts/content-record.schema.json",
				"revision": "fixture-1", "groups": map[string]any{"field": "book", "label": "Sourcebook"},
			}}
			files["contracts/content-record.schema.json"] = []byte(`{
				"type":"object","required":["kind","id","name","book"],
				"properties":{"kind":{"type":"string"},"id":{"type":"string"},"name":{"type":"string"},"book":{"type":"string"}}
			}`)
			files["content/rules/spell/shield.json"] = []byte(`{"kind":"spell","id":"shield","name":"Shield","book":"phb"}`)
		}
		services["provides"] = []any{map[string]any{
			"contract": spec.Contract, "version": spec.ContractVersion,
			"transport": transport, "schema": serviceDocument,
		}}
		files[serviceDocument] = mustJSON(t, map[string]any{
			"contract": spec.Contract, "version": spec.ContractVersion, "allowsExclusive": false,
			"methods": map[string]any{
				methodName: map[string]any{
					"requestSchema": "contracts/request.schema.json", "responseSchema": "contracts/response.schema.json",
					"maxDeadlineMs": 2000, "idempotency": "optional",
				},
			},
		})
		files["contracts/request.schema.json"] = requestSchema
		files["contracts/response.schema.json"] = responseSchema
	}
	if spec.ConsumeContract != "" {
		services["consumes"] = []any{map[string]any{
			"contract": spec.ConsumeContract, "range": "^3.0.0", "cardinality": "one",
			"required": !spec.OptionalConsume, "selection": "operator",
		}}
	}
	if len(services) > 0 {
		manifest["services"] = services
	}
	if spec.Rules != nil {
		manifest["rules"] = spec.Rules
	}
	if spec.ContentGroups != nil {
		manifest["content"].([]any)[0].(map[string]any)["groups"] = spec.ContentGroups
	}
	files["addon.json"] = mustJSON(t, manifest)
	return writePackageZip(t, files)
}

func writePackageZip(t *testing.T, files map[string][]byte) string {
	t.Helper()
	digests := make(map[string]string, len(files))
	for name, body := range files {
		digest := sha256.Sum256(body)
		digests[name] = hex.EncodeToString(digest[:])
	}
	allFiles := make(map[string][]byte, len(files)+1)
	for name, body := range files {
		allFiles[name] = body
	}
	allFiles["checksums.json"] = mustJSON(t, map[string]any{"algorithm": "sha256", "files": digests})
	names := make([]string, 0, len(allFiles))
	for name := range allFiles {
		names = append(names, name)
	}
	sort.Strings(names)
	filename := filepath.Join(t.TempDir(), "addon.zip")
	file, err := os.Create(filename)
	if err != nil {
		t.Fatal(err)
	}
	writer := zip.NewWriter(file)
	for _, name := range names {
		header := &zip.FileHeader{Name: name, Method: zip.Deflate}
		if name == "worker/windows-amd64/addon.exe" {
			header.SetMode(0o755)
		}
		part, err := writer.CreateHeader(header)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write(allFiles[name]); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	return filename
}

func mustJSON(t *testing.T, value any) []byte {
	t.Helper()
	body, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return body
}

func testDatabase(t *testing.T) *sql.DB {
	t.Helper()
	db, err := codexsqlite.Open(context.Background(), filepath.Join(t.TempDir(), "codex.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	result, err := codexsqlite.Migrate(context.Background(), db, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	if result.CurrentVersion == 0 {
		t.Fatal("no migrations were applied")
	}
	return db
}

func testManager(
	t *testing.T,
	db *sql.DB,
	packageDirectory string,
	factory RuntimeFactory,
) (*Manager, *servicebroker.Broker) {
	t.Helper()
	inspector, err := packageinspect.New(packageinspect.DefaultLimits)
	if err != nil {
		t.Fatal(err)
	}
	brokerStore, err := servicebroker.NewStore(db)
	if err != nil {
		t.Fatal(err)
	}
	contexts, err := requestcontext.New(requestcontext.Config{})
	if err != nil {
		t.Fatal(err)
	}
	broker, err := servicebroker.New(brokerStore, servicebroker.NewRuntimeDirectory(), contexts)
	if err != nil {
		t.Fatal(err)
	}
	stageCounter := 0
	manager, err := New(Config{
		DB: db, PackageDirectory: packageDirectory, Inspector: inspector, Broker: broker,
		DataLifecycle:  &fakeDataLifecycle{},
		RuntimeFactory: factory, HostVersion: "2.0.0", AddonAPIVersion: "3.0.0",
		WorkerProtocolVersion: "1.0.0", AvailableCapabilities: []string{"worker.native"},
		Now: func() time.Time { return time.Date(2026, time.August, 31, 12, 0, 0, 0, time.UTC) },
		GenerateID: func() (string, error) {
			stageCounter++
			return fmt.Sprintf("stage%011d", stageCounter), nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	return manager, broker
}

type fakeDataLifecycle struct {
	mu                 sync.Mutex
	issues             []datalifecycle.Issue
	activationBegins   int
	deactivationBegins int
	commits            int
}

func (lifecycle *fakeDataLifecycle) ReviewActivation(
	context.Context, string, *datacontract.Registry,
) ([]datalifecycle.Issue, error) {
	lifecycle.mu.Lock()
	defer lifecycle.mu.Unlock()
	return append([]datalifecycle.Issue(nil), lifecycle.issues...), nil
}

func (lifecycle *fakeDataLifecycle) BeginActivation(
	context.Context, string, string, *datacontract.Registry,
) (datalifecycle.Transition, error) {
	lifecycle.mu.Lock()
	lifecycle.activationBegins++
	lifecycle.mu.Unlock()
	return &fakeDataTransition{commit: lifecycle.recordCommit}, nil
}

func (lifecycle *fakeDataLifecycle) BeginDeactivation(string, string) datalifecycle.Transition {
	lifecycle.mu.Lock()
	lifecycle.deactivationBegins++
	lifecycle.mu.Unlock()
	return &fakeDataTransition{commit: lifecycle.recordCommit}
}

func (lifecycle *fakeDataLifecycle) recordCommit() {
	lifecycle.mu.Lock()
	defer lifecycle.mu.Unlock()
	lifecycle.commits++
}

func (lifecycle *fakeDataLifecycle) counts() (int, int, int) {
	lifecycle.mu.Lock()
	defer lifecycle.mu.Unlock()
	return lifecycle.activationBegins, lifecycle.deactivationBegins, lifecycle.commits
}

type fakeDataTransition struct {
	once   sync.Once
	commit func()
}

func (transition *fakeDataTransition) Commit() {
	transition.once.Do(transition.commit)
}

func (transition *fakeDataTransition) Rollback() {
	transition.once.Do(func() {})
}

func assertProviderGeneration(
	t *testing.T,
	broker *servicebroker.Broker,
	contract, generation, version string,
) {
	t.Helper()
	providers, err := broker.ListProviders(context.Background(), contract)
	if err != nil {
		t.Fatal(err)
	}
	if len(providers) != 1 || providers[0].ActiveGeneration != generation || providers[0].ContractVersion != version {
		t.Fatalf("provider catalog = %+v", providers)
	}
}

func assertServiceCall(t *testing.T, broker *servicebroker.Broker, consumer, contract, versionRange string) {
	t.Helper()
	handle, err := broker.ConnectOne(context.Background(), servicebroker.Requirement{
		ConsumerAddonID: consumer, Contract: contract, Range: versionRange,
		Cardinality: servicebroker.CardinalityOne, Selection: servicebroker.SelectionOperator,
		Scope: servicebroker.GlobalScope(),
	})
	if err != nil {
		t.Fatal(err)
	}
	result, err := broker.Call(context.Background(), handle, servicebroker.MethodCall{
		Method: "evaluate-character", Params: map[string]any{"value": 4},
		Context: servicebroker.CallContext{
			Deadline: time.Now().Add(time.Second), Actor: workerrpc.Actor{Role: "system"},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if string(result) != `{"result":8}` {
		t.Fatalf("service result = %s", result)
	}
}

func containsLog(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

type fakeRuntimeFactory struct {
	mu           sync.Mutex
	log          []string
	specs        []RuntimeSpec
	failVersions map[string]error
	lastActor    workerrpc.Actor
}

func (factory *fakeRuntimeFactory) LastActor() workerrpc.Actor {
	factory.mu.Lock()
	defer factory.mu.Unlock()
	return factory.lastActor
}

func (factory *fakeRuntimeFactory) New(spec RuntimeSpec) (Runtime, error) {
	factory.mu.Lock()
	factory.specs = append(factory.specs, spec)
	factory.mu.Unlock()
	return &fakeRuntime{factory: factory, spec: spec, startError: factory.failVersions[spec.Identity.Version]}, nil
}

func (factory *fakeRuntimeFactory) Log() []string {
	factory.mu.Lock()
	defer factory.mu.Unlock()
	return append([]string(nil), factory.log...)
}

func (factory *fakeRuntimeFactory) Specs() []RuntimeSpec {
	factory.mu.Lock()
	defer factory.mu.Unlock()
	return append([]RuntimeSpec(nil), factory.specs...)
}

type fakeRuntime struct {
	factory    *fakeRuntimeFactory
	spec       RuntimeSpec
	startError error
	started    bool
}

func (runtime *fakeRuntime) Start(context.Context) error {
	runtime.factory.mu.Lock()
	defer runtime.factory.mu.Unlock()
	runtime.factory.log = append(runtime.factory.log, "start:"+runtime.spec.Identity.AddonID+":"+runtime.spec.Identity.Generation)
	if runtime.startError != nil {
		return runtime.startError
	}
	runtime.started = true
	return nil
}

func (runtime *fakeRuntime) Shutdown(context.Context) error {
	runtime.factory.mu.Lock()
	defer runtime.factory.mu.Unlock()
	runtime.factory.log = append(runtime.factory.log, "stop:"+runtime.spec.Identity.AddonID+":"+runtime.spec.Identity.Generation)
	runtime.started = false
	return nil
}

func (runtime *fakeRuntime) Call(
	_ context.Context,
	_ string,
	_ any,
	meta *workerrpc.Meta,
) (json.RawMessage, error) {
	if !runtime.started || meta == nil || meta.Generation != runtime.spec.Identity.Generation {
		return nil, errors.New("fake runtime is not active for requested generation")
	}
	if meta.Actor != nil {
		runtime.factory.mu.Lock()
		runtime.factory.lastActor = *meta.Actor
		runtime.factory.mu.Unlock()
	}
	return json.RawMessage(`{"result":8}`), nil
}

func (runtime *fakeRuntime) Snapshot() workersupervisor.Snapshot {
	state := workersupervisor.StateStopped
	if runtime.started {
		state = workersupervisor.StateReady
	}
	return workersupervisor.Snapshot{Identity: runtime.spec.Identity, State: state}
}

var _ RuntimeFactory = (*fakeRuntimeFactory)(nil)
var _ Runtime = (*fakeRuntime)(nil)
