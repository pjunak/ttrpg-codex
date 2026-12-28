package packagemanager

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/pjunak/ttrpg-codex/internal/addons/servicebroker"
	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
)

func TestBrowserCanOptIntoOwnWorkerWithoutStartupSelfBinding(t *testing.T) {
	t.Parallel()
	db := testDatabase(t)
	factory := &fakeRuntimeFactory{}
	manager, _ := testManager(t, db, filepath.Join(t.TempDir(), "packages"), factory)
	ctx := context.Background()
	spec := packageSpec{ID: "engine-addon", Version: "1.0.0", Contract: "dnd5e.rules-engine", ContractVersion: "3.1.0",
		ConsumeContract: "dnd5e.rules-engine", OptionalConsume: true, Worker: true, UIEntry: "web/index.js"}
	generation, err := manager.Stage(ctx, writeAddonPackage(t, spec))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(ctx, ActivationPlan{AddonID: spec.ID, GenerationID: generation.GenerationID, ExpectedStateRevision: 0}); err != nil {
		t.Fatal(err)
	}
	if len(factory.Specs()[0].BoundServices) != 0 {
		t.Fatal("worker bound itself")
	}
	request := BrowserServiceRequest{Contract: spec.Contract, Range: "^3.0.0", Cardinality: "one"}
	ordinary, err := manager.ConnectBrowserService(ctx, spec.ID, generation.GenerationID, request)
	if err != nil || len(ordinary.Providers) != 0 {
		t.Fatalf("default connection = %+v, %v", ordinary, err)
	}
	request.IncludeOwn = true
	own, err := manager.ConnectBrowserService(ctx, spec.ID, generation.GenerationID, request)
	if err != nil || len(own.Providers) != 1 {
		t.Fatalf("own connection = %+v, %v", own, err)
	}
	provider := own.Providers[0]
	target := BrowserServiceTarget{Contract: spec.Contract, ProviderAddonID: spec.ID, ContractVersion: provider.ContractVersion, Generation: provider.Generation}
	call := servicebroker.MethodCall{Method: "evaluate-character", Params: map[string]any{"value": 4}, Context: servicebroker.CallContext{Actor: workerrpc.Actor{Role: "dm", ID: "test-dm"}}}
	if result, err := manager.CallBrowserService(ctx, spec.ID, generation.GenerationID, target, call); err != nil || string(result) != `{"result":8}` {
		t.Fatalf("own call = %s, %v", result, err)
	}
	request.Range = "*"
	if _, err := manager.ConnectBrowserService(ctx, spec.ID, generation.GenerationID, request); !errors.Is(err, ErrServiceResolution) {
		t.Fatalf("widened declaration = %v", err)
	}
	target.BindingRevision++
	if _, err := manager.CallBrowserService(ctx, spec.ID, generation.GenerationID, target, call); !errors.Is(err, servicebroker.ErrStaleBinding) {
		t.Fatalf("forged binding = %v", err)
	}
	target.BindingRevision = 0
	target.Contract = "undeclared.service"
	if _, err := manager.CallBrowserService(ctx, spec.ID, generation.GenerationID, target, call); !errors.Is(err, servicebroker.ErrStaleBinding) {
		t.Fatalf("undeclared service = %v", err)
	}
}

func TestBrowserReachesOwnWorkerWithoutConsumerDeclaration(t *testing.T) {
	t.Parallel()
	db := testDatabase(t)
	factory := &fakeRuntimeFactory{}
	manager, _ := testManager(t, db, filepath.Join(t.TempDir(), "packages"), factory)
	ctx := context.Background()
	spec := packageSpec{ID: "sheet-addon", Version: "1.0.0", Contract: "dnd5e.character", ContractVersion: "3.0.0",
		Worker: true, UIEntry: "web/index.js"}
	generation, err := manager.Stage(ctx, writeAddonPackage(t, spec))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Activate(ctx, ActivationPlan{AddonID: spec.ID, GenerationID: generation.GenerationID, ExpectedStateRevision: 0}); err != nil {
		t.Fatal(err)
	}
	own, err := manager.ConnectBrowserService(ctx, spec.ID, generation.GenerationID, BrowserServiceRequest{Contract: spec.Contract, Own: true})
	if err != nil || len(own.Providers) != 1 || own.Providers[0].AddonID != spec.ID ||
		own.Range != spec.ContractVersion || own.Cardinality != "one" {
		t.Fatalf("own connection = %+v, %v", own, err)
	}
	provider := own.Providers[0]
	target := BrowserServiceTarget{Contract: spec.Contract, ProviderAddonID: spec.ID, ContractVersion: provider.ContractVersion, Generation: provider.Generation}
	call := servicebroker.MethodCall{Method: "evaluate-character", Params: map[string]any{"value": 4}, Context: servicebroker.CallContext{Actor: workerrpc.Actor{Role: "player", ID: "test-player"}}}
	if result, err := manager.CallBrowserService(ctx, spec.ID, generation.GenerationID, target, call); err != nil || string(result) != `{"result":8}` {
		t.Fatalf("own call = %s, %v", result, err)
	}
	if _, err := manager.ConnectBrowserService(ctx, spec.ID, generation.GenerationID, BrowserServiceRequest{Contract: "other.service", Own: true}); !errors.Is(err, ErrServiceResolution) {
		t.Fatalf("contract the package does not provide = %v", err)
	}
	if _, err := manager.ConnectBrowserService(ctx, spec.ID, generation.GenerationID, BrowserServiceRequest{Contract: spec.Contract, Range: "^3.0.0", Cardinality: "one"}); !errors.Is(err, ErrServiceResolution) {
		t.Fatalf("undeclared consumer connection = %v", err)
	}
}

// A page without a worker and a worker that read each other's services both
// stay connected after a restart, whichever starts first.
func TestPagesReachProvidersThatReadThemBack(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	db, root := testDatabase(t), filepath.Join(t.TempDir(), "packages")
	manager, _ := testManager(t, db, root, &fakeRuntimeFactory{})
	generations := map[string]string{}
	for _, spec := range []packageSpec{
		{ID: "a-pages", Version: "1.0.0", UIEntry: "web/index.js", ContentService: true, Contract: "dnd5e.rules-data",
			ContractVersion: "3.0.0", ConsumeContract: "dnd5e.rules-engine", OptionalConsume: true},
		{ID: "z-worker", Version: "1.0.0", Worker: true, Contract: "dnd5e.rules-engine", ContractVersion: "3.1.0",
			ConsumeContract: "dnd5e.rules-data", OptionalConsume: true},
	} {
		generation, err := manager.Stage(ctx, writeAddonPackage(t, spec))
		if err != nil {
			t.Fatal(err)
		}
		generations[spec.ID] = generation.GenerationID
		review, err := manager.PrepareActivationReview(ctx, spec.ID, generation.GenerationID)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := manager.ApproveActivationReview(ctx, review.ReviewID, nil); err != nil {
			t.Fatal(err)
		}
		if result, err := manager.ActivateReviewed(ctx, review.ReviewID); err != nil || result.RecoveryError != "" {
			t.Fatalf("activate %s = %+v, %v", spec.ID, result, err)
		}
	}
	factory := &fakeRuntimeFactory{}
	restarted, _ := testManager(t, db, root, factory)
	if results, err := restarted.Recover(ctx); err != nil || len(results) != 2 || !results[0].Recovered || !results[1].Recovered {
		t.Fatalf("recovery = %+v, %v", results, err)
	}
	if bound := factory.Specs()[0].BoundServices; len(bound) != 1 || bound[0].ProviderAddonID != "a-pages" {
		t.Fatalf("worker connections = %+v", bound)
	}
	connection, err := restarted.ConnectBrowserService(ctx, "a-pages", generations["a-pages"],
		BrowserServiceRequest{Contract: "dnd5e.rules-engine", Range: "^3.0.0", Cardinality: "one"})
	if err != nil || len(connection.Providers) != 1 || connection.Providers[0].AddonID != "z-worker" {
		t.Fatalf("page connections = %+v, %v", connection, err)
	}
	provider := connection.Providers[0]
	target := BrowserServiceTarget{Contract: "dnd5e.rules-engine", ProviderAddonID: "z-worker", ContractVersion: provider.ContractVersion,
		Generation: provider.Generation, BindingRevision: provider.BindingRevision}
	call := servicebroker.MethodCall{Method: "evaluate-character", Params: map[string]any{"value": 4}, Context: servicebroker.CallContext{Actor: workerrpc.Actor{Role: "dm", ID: "test-dm"}}}
	if result, err := restarted.CallBrowserService(ctx, "a-pages", generations["a-pages"], target, call); err != nil || string(result) != `{"result":8}` {
		t.Fatalf("page call = %s, %v", result, err)
	}
}
