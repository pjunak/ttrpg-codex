package campaignimport

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pjunak/ttrpg-codex/internal/addons/datacontract"
	"github.com/pjunak/ttrpg-codex/internal/application/addondata"
	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
	"github.com/pjunak/ttrpg-codex/internal/events"
	storage "github.com/pjunak/ttrpg-codex/internal/storage/sqlite"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/addondatastore"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/campaignstore"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/migrations"
	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
)

const sampleBundle = `{"format":"ttrpg-codex-campaign-bundle","schemaVersion":1,"generatedAt":0,"records":{"characters":[{"ref":"new-hero","operation":"create","record":{"name":"Aria","visibility":"public","description":"Authored prose","location":{"$ref":"secret-place"}}}],"locations":[{"ref":"secret-place","operation":"create","record":{"name":"Secret lair","visibility":"dm","mapNotes":"Hidden note"}}]}}`

type contributorFunc func(context.Context, workerrpc.Actor, string, string, json.RawMessage) (addondatastore.Transaction, error)

func (f contributorFunc) PrepareCampaignContribution(ctx context.Context, actor workerrpc.Actor, id, contributor string, body json.RawMessage) (addondatastore.Transaction, error) {
	return f(ctx, actor, id, contributor, body)
}

const dmSession = "dm-session"

// generation is the active one of the add-on that contributes to bundles.
var generation = strings.Repeat("a", 64)

func setup(t *testing.T) (*Service, *sql.DB, *campaignstore.Store, *events.Broker) {
	t.Helper()
	ctx := context.Background()
	db, err := storage.Open(ctx, filepath.Join(t.TempDir(), "codex.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if _, err = storage.Migrate(ctx, db, migrations.FS); err != nil {
		t.Fatal(err)
	}
	broker, err := events.New(events.Config{DB: db})
	if err != nil {
		t.Fatal(err)
	}
	core, err := campaignstore.New(campaignstore.Config{DB: db, Events: broker})
	if err != nil {
		t.Fatal(err)
	}
	addons, err := addondatastore.New(addondatastore.Config{DB: db, Events: broker})
	if err != nil {
		t.Fatal(err)
	}
	service, err := New(db, core, addons, addonRulesFunc(allowImport), nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO addon_package_generations(addon_id,generation_id,addon_version,archive_sha256,manifest_json,installed_at) VALUES('planning-addon',?,'1.0.0',?,'{}',?)`, generation, generation, time.Now().Format(time.RFC3339Nano)); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO addon_package_states(addon_id,active_generation_id,updated_at) VALUES('planning-addon',?,?)`, generation, time.Now().Format(time.RFC3339Nano)); err != nil {
		t.Fatal(err)
	}
	return service, db, core, broker
}
func preview(t *testing.T, service *Service, body string) Preview {
	t.Helper()
	result, err := service.Preview(context.Background(), dmSession, json.RawMessage(body))
	if err != nil {
		t.Fatal(err)
	}
	return result
}
func assertKind(t *testing.T, err error, kind string) {
	t.Helper()
	var rpc *workerrpc.RPCError
	if !errors.As(err, &rpc) || rpc.Data == nil || rpc.Data.Kind != kind {
		t.Fatalf("error = %v, want %s", err, kind)
	}
}
func assertRefused(t *testing.T, err error, reason string) {
	t.Helper()
	var refusal *Refusal
	if !errors.As(err, &refusal) || !strings.HasPrefix(refusal.Error(), reason) {
		t.Fatalf("error = %v, want a refusal %q", err, reason)
	}
}
func records(t *testing.T, core *campaignstore.Store) []campaign.Record {
	t.Helper()
	snapshot, err := core.Snapshot(context.Background(), true)
	if err != nil {
		t.Fatal(err)
	}
	return snapshot.Records
}

func TestPreviewRetainsTheExactPlanForOneCommit(t *testing.T) {
	service, _, core, _ := setup(t)
	ctx := context.Background()
	review := preview(t, service, sampleBundle)
	if len(records(t, core)) != 0 || len(review.Changes) != 2 {
		t.Fatalf("preview mutated data or incorrect changes: %+v", review)
	}
	_, err := service.Commit(ctx, "another-session", review.Token)
	assertKind(t, err, workerrpc.KindNotFound)
	receipt, err := service.Commit(ctx, dmSession, review.Token)
	if err != nil {
		t.Fatal(err)
	}
	if receipt.Writes != 2 {
		t.Fatalf("receipt=%+v", receipt)
	}
	for _, record := range records(t, core) {
		matched := false
		for _, change := range review.Changes {
			if change.ID == record.Key {
				matched = string(change.Value) == string(record.Value)
			}
		}
		if !matched {
			t.Fatalf("commit differs from preview: %+v", record)
		}
	}
	_, err = service.Commit(ctx, dmSession, review.Token)
	assertKind(t, err, workerrpc.KindNotFound)
}

func TestCancelExpiryAndConflictsConsumePreview(t *testing.T) {
	for _, scenario := range []string{"cancel", "expiry", "data", "cancelled-context"} {
		t.Run(scenario, func(t *testing.T) {
			service, _, core, _ := setup(t)
			ctx := context.Background()
			review := preview(t, service, sampleBundle)
			switch scenario {
			case "cancel":
				if err := service.Cancel(dmSession, review.Token); err != nil {
					t.Fatal(err)
				}
			case "expiry":
				service.now = func() time.Time { return time.Now().Add(time.Hour) }
			case "data":
				_, err := core.Transact(ctx, campaign.Transaction{ActorID: "other", Mutations: []campaign.Mutation{{Kind: campaign.Put, Collection: campaign.Settings, Key: "test", Value: json.RawMessage(`{"value":true}`)}}})
				if err != nil {
					t.Fatal(err)
				}
			case "cancelled-context":
				var cancel context.CancelFunc
				ctx, cancel = context.WithCancel(ctx)
				cancel()
			}
			if _, err := service.Commit(ctx, dmSession, review.Token); err == nil {
				t.Fatal("invalid preview committed")
			}
			for _, record := range records(t, core) {
				if record.Collection == campaign.Characters || record.Collection == campaign.Locations {
					t.Fatal("partial import")
				}
			}
			if _, err := service.Commit(context.Background(), dmSession, review.Token); err == nil {
				t.Fatal("failed token reused")
			}
		})
	}
}

func TestClosedBundleAndTypedReferences(t *testing.T) {
	service, _, _, _ := setup(t)
	for name, body := range map[string]string{
		"extra":         strings.Replace(sampleBundle, `"generatedAt":0`, `"generatedAt":0,"settings":{}`, 1),
		"unknown-field": strings.Replace(sampleBundle, `"description":"Authored prose"`, `"arbitraryField":true`, 1),
		"wrong-type":    strings.Replace(sampleBundle, `"location":{"$ref":"secret-place"}`, `"location":{"$ref":"new-hero"}`, 1),
		"duplicate":     strings.Replace(sampleBundle, `"ref":"secret-place"`, `"ref":"new-hero"`, 1),
		"missing":       strings.Replace(sampleBundle, `"$ref":"secret-place"`, `"$id":{"collection":"locations","id":"missing"}`, 1),
		"empty":         `{"format":"ttrpg-codex-campaign-bundle","schemaVersion":1,"generatedAt":0,"records":{}}`,
	} {
		t.Run(name, func(t *testing.T) {
			_, err := service.Preview(context.Background(), dmSession, json.RawMessage(body))
			if name == "empty" {
				assertKind(t, err, workerrpc.KindValidationFailed)
			} else {
				assertRefused(t, err, "")
			}
		})
	}
}

func contributionBundle() string {
	return strings.TrimSuffix(sampleBundle, "}") + `,"addonImports":[{"addonId":"planning-addon","contributorId":"planning-json","document":{"target":{"$ref":"new-hero"}}}]}`
}
func attachContributor(service *Service, calls *int) {
	service.contributors = contributorFunc(func(_ context.Context, actor workerrpc.Actor, addonID, contributor string, body json.RawMessage) (addondatastore.Transaction, error) {
		*calls++
		if actor.Role != "dm" || addonID != "planning-addon" || contributor != "planning-json" || strings.Contains(string(body), "$ref") {
			return addondatastore.Transaction{}, errors.New("invalid contributor call")
		}
		definition := datacontract.Description{Kind: datacontract.Collection, ID: "notes", Keyed: true, Visibility: datacontract.VisibilityDM, Schema: "contracts/note.schema.json", SchemaVersion: "1.0.0", SchemaSHA256: strings.Repeat("b", 64)}
		return addondatastore.Transaction{AddonID: addonID, GenerationID: generation, ExpectedDataSets: []addondatastore.DataSetRevision{{Kind: datacontract.Collection, DataID: "notes", Revision: 0}}, Mutations: []addondatastore.Mutation{{Kind: addondatastore.Put, Definition: definition, Key: "note", Value: body, Audience: events.AudienceDM}}}, nil
	})
}

type addonRulesFunc func(context.Context, addondatastore.Transaction) error

func (rules addonRulesFunc) ValidateImport(ctx context.Context, transaction addondatastore.Transaction) error {
	return rules(ctx, transaction)
}
func allowImport(context.Context, addondatastore.Transaction) error { return nil }

func TestContributionMustPassAddonDataRules(t *testing.T) {
	service, _, core, _ := setup(t)
	calls := 0
	attachContributor(service, &calls)
	service.addonRules = addonRulesFunc(func(context.Context, addondatastore.Transaction) error {
		return addondata.ErrUniqueIndexConflict
	})
	_, err := service.Preview(context.Background(), dmSession, json.RawMessage(contributionBundle()))
	assertKind(t, err, workerrpc.KindValidationFailed)

	service.addonRules = addonRulesFunc(allowImport)
	review := preview(t, service, contributionBundle())
	service.addonRules = addonRulesFunc(func(context.Context, addondatastore.Transaction) error {
		return addondata.ErrInactiveGeneration
	})
	_, err = service.Commit(context.Background(), dmSession, review.Token)
	assertKind(t, err, workerrpc.KindConflict)
	if len(records(t, core)) != 0 {
		t.Fatal("rejected contribution committed core records")
	}
}

func TestAtomicCoreAndContributionRollbackAndStaleGuard(t *testing.T) {
	for _, scenario := range []string{"success", "write-failure", "addon-stale"} {
		t.Run(scenario, func(t *testing.T) {
			service, db, core, broker := setup(t)
			ctx := context.Background()
			calls := 0
			attachContributor(service, &calls)
			review := preview(t, service, contributionBundle())
			if calls != 1 || len(records(t, core)) != 0 {
				t.Fatal("preview side effect")
			}
			var err error
			switch scenario {
			case "write-failure":
				_, err = db.Exec(`CREATE TRIGGER reject_import BEFORE INSERT ON addon_documents BEGIN SELECT RAISE(ABORT,'test'); END`)
			case "addon-stale":
				_, err = db.Exec(`UPDATE addon_package_states SET active_generation_id=NULL WHERE addon_id='planning-addon'`)
			}
			if err != nil {
				t.Fatal(err)
			}
			receipt, err := service.Commit(ctx, dmSession, review.Token)
			if calls != 1 {
				t.Fatal("commit reran contributor")
			}
			var docs, commits int
			if scanErr := db.QueryRow("SELECT count(*) FROM addon_documents").Scan(&docs); scanErr != nil {
				t.Fatal(scanErr)
			}
			if scanErr := db.QueryRow("SELECT count(*) FROM campaign_commits").Scan(&commits); scanErr != nil {
				t.Fatal(scanErr)
			}
			replay, replayErr := broker.Replay(ctx, events.AudienceDM, 0, 100)
			if replayErr != nil {
				t.Fatal(replayErr)
			}
			if scenario == "success" {
				if err != nil || receipt.Writes != 3 || len(records(t, core)) != 2 || docs != 1 || commits != 1 || len(replay.Events) == 0 {
					t.Fatalf("atomic success: %+v %v %d %d", receipt, err, docs, commits)
				}
			} else if err == nil || len(records(t, core)) != 0 || docs != 0 || commits != 0 || len(replay.Events) != 0 {
				t.Fatalf("rollback failure: %v docs=%d commits=%d replay=%+v", err, docs, commits, replay)
			}
		})
	}
}
func TestConcurrentDoubleCommitPublishesOnce(t *testing.T) {
	service, _, core, _ := setup(t)
	review := preview(t, service, sampleBundle)
	var wait sync.WaitGroup
	results := make(chan error, 2)
	for range 2 {
		wait.Add(1)
		go func() {
			defer wait.Done()
			_, err := service.Commit(context.Background(), dmSession, review.Token)
			results <- err
		}()
	}
	wait.Wait()
	close(results)
	success := 0
	for err := range results {
		if err == nil {
			success++
		}
	}
	if success != 1 || len(records(t, core)) != 2 {
		t.Fatalf("successes=%d records=%d", success, len(records(t, core)))
	}
}

func TestPreviewKeepsLargeContributionNumbersExact(t *testing.T) {
	service, _, _, _ := setup(t)
	var received json.RawMessage
	service.contributors = contributorFunc(func(_ context.Context, _ workerrpc.Actor, addonID, _ string, body json.RawMessage) (addondatastore.Transaction, error) {
		received = append(json.RawMessage(nil), body...)
		return addondatastore.Transaction{AddonID: addonID, GenerationID: generation}, nil
	})
	bundle := strings.TrimSuffix(sampleBundle, "}") + `,"addonImports":[{"addonId":"planning-addon","contributorId":"planning-json","document":{"target":{"$ref":"new-hero"},"seed":1234567890123456789}}]}`
	preview(t, service, bundle)
	if !strings.Contains(string(received), `"seed":1234567890123456789`) {
		t.Fatalf("contribution document was rounded: %s", received)
	}
}

func TestNewEntriesStartHidden(t *testing.T) {
	service, _, core, _ := setup(t)
	bundle := `{"format":"ttrpg-codex-campaign-bundle","schemaVersion":1,"generatedAt":0,"records":{"characters":[
		{"ref":"stranger","operation":"create","record":{"name":"Aria","visibility":"public"}},
		{"ref":"member","operation":"create","record":{"name":"Bo","visibility":"dm","faction":"party"}}],
		"locations":[{"ref":"mill","operation":"create","record":{"name":"Mill","visibility":"public"}}],
		"relationships":[{"ref":"pair","operation":"create","record":{"source":{"$ref":"stranger"},"target":{"$ref":"member"},"type":"ally","visibility":"public"}}]}}`
	review := preview(t, service, bundle)
	if _, err := service.Commit(context.Background(), dmSession, review.Token); err != nil {
		t.Fatal(err)
	}
	want := map[string]string{"Aria": "dm", "Bo": "public", "Mill": "dm", "": "public"}
	stored := records(t, core)
	if len(stored) != len(want) {
		t.Fatalf("stored %d records", len(stored))
	}
	for _, record := range stored {
		var value struct{ Name, Visibility string }
		if err := json.Unmarshal(record.Value, &value); err != nil {
			t.Fatal(err)
		}
		if value.Visibility != want[value.Name] {
			t.Errorf("%q is %q, want %q", value.Name, value.Visibility, want[value.Name])
		}
	}
}

func TestRefusalNamesTheRecord(t *testing.T) {
	service, _, _, _ := setup(t)
	for broken, reason := range map[string]string{
		strings.Replace(sampleBundle, `{"$ref":"secret-place"}`, `{"$ref":"nowhere"}`, 1): `new-hero: `,
		strings.Replace(sampleBundle, `"ref":"new-hero"`, `"ref":"n"`, 1):                 `at '/records/characters/0/ref': `,
	} {
		_, err := service.Preview(context.Background(), dmSession, json.RawMessage(broken))
		assertRefused(t, err, reason)
	}
}
