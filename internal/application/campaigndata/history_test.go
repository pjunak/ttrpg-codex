package campaigndata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
	"github.com/pjunak/ttrpg-codex/internal/events"
	storage "github.com/pjunak/ttrpg-codex/internal/storage/sqlite"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/campaignstore"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/migrations"
)

type historyFixture struct {
	t       *testing.T
	records *campaignstore.Store
	service *Service
	history *History
	clock   time.Time
}

func newHistoryFixture(t *testing.T) *historyFixture {
	t.Helper()
	ctx := context.Background()
	db, err := storage.Open(ctx, filepath.Join(t.TempDir(), "codex.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if _, err := storage.Migrate(ctx, db, migrations.FS); err != nil {
		t.Fatal(err)
	}
	broker, err := events.New(events.Config{DB: db})
	if err != nil {
		t.Fatal(err)
	}
	fixture := &historyFixture{t: t, clock: time.Date(2026, 12, 1, 18, 0, 0, 0, time.UTC)}
	now := func() time.Time { return fixture.clock }
	if fixture.records, err = campaignstore.New(campaignstore.Config{DB: db, Events: broker, Now: now}); err != nil {
		t.Fatal(err)
	}
	if fixture.service, err = New(fixture.records); err != nil {
		t.Fatal(err)
	}
	fixture.service.now = now
	if fixture.history, err = NewHistory(fixture.service, fixture.records); err != nil {
		t.Fatal(err)
	}
	return fixture
}

func (fixture *historyFixture) revision(collection campaign.Collection, key string) int64 {
	fixture.t.Helper()
	state, err := fixture.records.State(context.Background(), collection, key)
	if err != nil {
		fixture.t.Fatal(err)
	}
	return state.Revision
}

func (fixture *historyFixture) mutate(role WriteRole, mutations ...campaign.Mutation) {
	fixture.t.Helper()
	fixture.clock = fixture.clock.Add(time.Minute)
	if _, err := fixture.service.Mutate(context.Background(), MutationAuthority{ActorID: "session:" + string(role), Role: role}, mutations); err != nil {
		fixture.t.Fatal(err)
	}
}

func (fixture *historyFixture) put(role WriteRole, collection campaign.Collection, key, body string) {
	fixture.t.Helper()
	fixture.mutate(role, campaign.Mutation{Kind: campaign.Put, Collection: collection, Key: key,
		ExpectedRevision: fixture.revision(collection, key), Value: raw(body)})
}

func (fixture *historyFixture) remove(role WriteRole, collection campaign.Collection, key string) {
	fixture.t.Helper()
	fixture.mutate(role, campaign.Mutation{Kind: campaign.Delete, Collection: collection, Key: key,
		ExpectedRevision: fixture.revision(collection, key)})
}

func (fixture *historyFixture) restore(role WriteRole, collection campaign.Collection, key string, revision int64) (campaign.Commit, error) {
	fixture.t.Helper()
	fixture.clock = fixture.clock.Add(time.Minute)
	return fixture.history.Restore(context.Background(), MutationAuthority{ActorID: "session:" + string(role), Role: role},
		RestoreRequest{Collection: collection, Key: key, Revision: revision, ExpectedRevision: fixture.revision(collection, key)})
}

func (fixture *historyFixture) value(collection campaign.Collection, key string) map[string]any {
	fixture.t.Helper()
	record, err := fixture.records.Get(context.Background(), collection, key)
	if err != nil {
		fixture.t.Fatal(err)
	}
	var value map[string]any
	if err := json.Unmarshal(record.Value, &value); err != nil {
		fixture.t.Fatal(err)
	}
	return value
}

// summary writes each version as "player updated description".
func (fixture *historyFixture) summary(role ViewRole, collection campaign.Collection, key string) []string {
	fixture.t.Helper()
	versions, err := fixture.history.Entry(context.Background(), role, collection, key)
	if err != nil {
		fixture.t.Fatal(err)
	}
	result := make([]string, 0, len(versions))
	for _, version := range versions {
		result = append(result, strings.TrimSpace(fmt.Sprintf("%s %s %s", version.By, version.Kind, strings.Join(version.Fields, ","))))
	}
	return result
}

func assertSummary(t *testing.T, got []string, want ...string) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("history = %q, want %q", got, want)
	}
}

func TestHistoryNamesTheRoleTheTimeAndWhatChanged(t *testing.T) {
	t.Parallel()
	fixture := newHistoryFixture(t)
	fixture.put(WriteDM, campaign.Characters, "mira", `{"id":"mira","name":"Mira","description":"A smith.","visibility":"public"}`)
	fixture.put(WritePlayer, campaign.Characters, "mira", `{"id":"mira","name":"Mira","description":"A spy."}`)
	want := []string{"player updated description", "dm created"}
	assertSummary(t, fixture.summary(ViewDM, campaign.Characters, "mira"), want...)
	assertSummary(t, fixture.summary(ViewPublic, campaign.Characters, "mira"), want...)

	versions, err := fixture.history.Entry(context.Background(), ViewPublic, campaign.Characters, "mira")
	if err != nil {
		t.Fatal(err)
	}
	if !versions[0].At.Equal(fixture.clock) || !strings.Contains(string(versions[1].Value), "A smith.") ||
		strings.Contains(string(versions[1].Value), "lastChange") {
		t.Fatalf("versions = %+v", versions)
	}
}

func TestPlayersNeverSeeWhatWasHiddenFromThem(t *testing.T) {
	t.Parallel()
	fixture := newHistoryFixture(t)
	fixture.put(WriteDM, campaign.Factions, "cult", `{"name":"Cult","visibility":"dm"}`)
	fixture.put(WriteDM, campaign.Characters, "mira", `{"id":"mira","name":"Mira","description":"Leads the [[Cult]].","visibility":"dm"}`)
	fixture.put(WriteDM, campaign.Characters, "mira", `{"id":"mira","name":"Mira","description":"A smith of the [[Cult]].","visibility":"public"}`)
	fixture.put(WriteDM, campaign.Characters, "mira", `{"id":"mira","name":"Mira","description":"A smith of the [[Cult]].","faction":"cult","visibility":"public"}`)

	assertSummary(t, fixture.summary(ViewDM, campaign.Characters, "mira"), "dm updated faction", "dm updated description,visibility", "dm created")
	assertSummary(t, fixture.summary(ViewPublic, campaign.Characters, "mira"), "dm created")
	versions, err := fixture.history.Entry(context.Background(), ViewPublic, campaign.Characters, "mira")
	if err != nil {
		t.Fatal(err)
	}
	if body := string(versions[0].Value); strings.Contains(body, "[[") || strings.Contains(body, "Leads") || strings.Contains(body, "cult") {
		t.Fatalf("hidden text reached a player: %s", body)
	}
	if _, err := fixture.history.Entry(context.Background(), ViewPublic, campaign.Factions, "cult"); !errors.Is(err, campaign.ErrNotFound) {
		t.Fatalf("hidden entry history = %v", err)
	}
	// The version from when the entry was hidden cannot be brought back either.
	if _, err := fixture.restore(WritePlayer, campaign.Characters, "mira", 1); !errors.Is(err, ErrVersionMissing) {
		t.Fatalf("restore of a hidden version = %v", err)
	}
	fixture.put(WriteDM, campaign.Characters, "mira", `{"id":"mira","name":"Mira","visibility":"dm"}`)
	if _, err := fixture.restore(WritePlayer, campaign.Characters, "mira", 3); !errors.Is(err, campaign.ErrNotFound) {
		t.Fatalf("restore of a hidden entry = %v", err)
	}
}

func TestRestoringAVersionKeepsVisibilityAndWhatPlayersCannotSee(t *testing.T) {
	t.Parallel()
	fixture := newHistoryFixture(t)
	fixture.put(WriteDM, campaign.Characters, "ghost", `{"id":"ghost","name":"Ghost","visibility":"dm"}`)
	fixture.put(WriteDM, campaign.Characters, "owl", `{"id":"owl","name":"Owl"}`)
	fixture.put(WriteDM, campaign.Locations, "inn", `{"id":"inn","name":"Inn","description":"Old","characters":["owl"],"visibility":"public"}`)
	fixture.put(WriteDM, campaign.Locations, "inn", `{"id":"inn","name":"Inn","description":"New","notes":"Trap","characters":["ghost"],"visibility":"public"}`)
	fixture.remove(WriteDM, campaign.Characters, "owl")

	if _, err := fixture.restore(WritePlayer, campaign.Locations, "inn", 1); err != nil {
		t.Fatal(err)
	}
	value := fixture.value(campaign.Locations, "inn")
	if value["description"] != "Old" || value["notes"] != "Trap" || !reflect.DeepEqual(value["characters"], []any{"ghost"}) {
		t.Fatalf("restored location = %#v", value)
	}
	assertSummary(t, fixture.summary(ViewPublic, campaign.Locations, "inn")[:1], "player updated description")

	// The DM hides the entry; an older public version does not reveal it again.
	fixture.put(WriteDM, campaign.Locations, "inn", `{"id":"inn","name":"Inn","description":"New","visibility":"dm"}`)
	if _, err := fixture.restore(WriteDM, campaign.Locations, "inn", 1); err != nil {
		t.Fatal(err)
	}
	if value := fixture.value(campaign.Locations, "inn"); value["visibility"] != "dm" || value["description"] != "Old" {
		t.Fatalf("restored hidden location = %#v", value)
	}
}

func TestADeletedEntryReturnsWithItsConnections(t *testing.T) {
	t.Parallel()
	fixture := newHistoryFixture(t)
	for _, key := range []string{"mira", "jan", "ghost"} {
		visibility := "public"
		if key == "ghost" {
			visibility = "dm"
		}
		fixture.put(WriteDM, campaign.Characters, key, `{"id":"`+key+`","name":"`+key+`","visibility":"`+visibility+`"}`)
	}
	knows, haunts := relationshipKey("mira", "jan", "ally"), relationshipKey("ghost", "mira", "ally")
	fixture.put(WriteDM, campaign.Relationships, knows, `{"source":"mira","target":"jan","type":"ally"}`)
	fixture.put(WriteDM, campaign.Relationships, haunts, `{"source":"ghost","target":"mira","type":"ally","visibility":"dm"}`)
	fixture.put(WriteDM, campaign.Events, "feast", `{"id":"feast","name":"Feast","characters":["mira","jan"]}`)
	fixture.put(WriteDM, campaign.Events, "fight", `{"id":"fight","name":"Fight","characters":["mira"]}`)

	fixture.remove(WritePlayer, campaign.Characters, "mira")
	fixture.put(WritePlayer, campaign.Events, "fight", `{"id":"fight","name":"Brawl","characters":[]}`)
	deleted, err := fixture.history.Deleted(context.Background(), ViewPublic)
	if err != nil || len(deleted) != 1 || deleted[0].Name != "mira" || deleted[0].By != campaign.RolePlayer {
		t.Fatalf("deleted entries = %+v, %v", deleted, err)
	}
	commit, err := fixture.restore(WritePlayer, campaign.Characters, "mira", deleted[0].Revision)
	if err != nil {
		t.Fatal(err)
	}
	if len(commit.Results) != 1 || commit.Results[0].Key != "mira" {
		t.Fatalf("receipt names more than the entry: %+v", commit.Results)
	}
	fixture.value(campaign.Relationships, knows)
	if value := fixture.value(campaign.Relationships, haunts); value["visibility"] != "dm" {
		t.Fatalf("hidden relationship = %#v", value)
	}
	if value := fixture.value(campaign.Events, "feast"); !reflect.DeepEqual(value["characters"], []any{"mira", "jan"}) {
		t.Fatalf("untouched event = %#v", value)
	}
	// An entry changed since the deletion keeps that change.
	if value := fixture.value(campaign.Events, "fight"); value["name"] != "Brawl" || len(value["characters"].([]any)) != 0 {
		t.Fatalf("changed event = %#v", value)
	}
	if deleted, _ = fixture.history.Deleted(context.Background(), ViewDM); len(deleted) != 0 {
		t.Fatalf("restored entry is still listed: %+v", deleted)
	}
	assertSummary(t, fixture.summary(ViewPublic, campaign.Characters, "mira"), "player restored", "player deleted", "dm updated relationships", "dm created")
}

func TestPlayersCannotBringBackWhatTheDMRemoved(t *testing.T) {
	t.Parallel()
	fixture := newHistoryFixture(t)
	fixture.put(WriteDM, campaign.Characters, "mira", `{"id":"mira","name":"Mira"}`)
	fixture.remove(WriteDM, campaign.Characters, "mira")
	if deleted, err := fixture.history.Deleted(context.Background(), ViewPublic); err != nil || len(deleted) != 0 {
		t.Fatalf("player list = %+v, %v", deleted, err)
	}
	if _, err := fixture.restore(WritePlayer, campaign.Characters, "mira", 2); !errors.Is(err, ErrVersionMissing) {
		t.Fatalf("player restore = %v", err)
	}
	if _, err := fixture.restore(WriteDM, campaign.Characters, "mira", 2); err != nil {
		t.Fatal(err)
	}
}

func TestCompanionHistoryFollowsItsOwnerAndStaysBounded(t *testing.T) {
	t.Parallel()
	fixture := newHistoryFixture(t)
	fixture.put(WriteDM, campaign.Characters, "ghost", `{"id":"ghost","name":"Ghost","visibility":"dm"}`)
	fixture.put(WriteDM, campaign.Companions, "wolf", `{"id":"wolf","name":"Wolf","ownerType":"character","ownerId":"ghost"}`)
	fixture.put(WriteDM, campaign.Companions, "wolf", `{"id":"wolf","name":"Wolf","ownerType":"party"}`)
	assertSummary(t, fixture.summary(ViewDM, campaign.Companions, "wolf"), "dm updated ownerId,ownerType", "dm created")
	if got := fixture.summary(ViewPublic, campaign.Companions, "wolf"); len(got) != 1 {
		t.Fatalf("player sees the hidden owner's version: %q", got)
	}
	for index := range campaignstore.MaximumVersions + 5 {
		fixture.put(WritePlayer, campaign.Companions, "wolf", fmt.Sprintf(`{"id":"wolf","name":"Wolf %d","ownerType":"party"}`, index))
	}
	if got := fixture.summary(ViewDM, campaign.Companions, "wolf"); len(got) != campaignstore.MaximumVersions {
		t.Fatalf("history keeps %d versions", len(got))
	}
}
