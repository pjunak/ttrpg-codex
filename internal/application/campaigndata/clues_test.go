package campaigndata

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
)

// clueTexts writes a mystery's clues as "text>key|text".
func clueTexts(value map[string]any) string {
	clues, _ := value["clues"].([]any)
	parts := make([]string, 0, len(clues))
	for _, item := range clues {
		clue := item.(map[string]any)
		part, _ := clue["text"].(string)
		if key, _ := clue["key"].(string); key != "" {
			part += ">" + key
		}
		parts = append(parts, part)
	}
	return strings.Join(parts, "|")
}

func cluesFixture() []campaign.Record {
	public, dm := campaign.VisibilityPublic, campaign.VisibilityDM
	return []campaign.Record{
		activityFixtureRecord(campaign.Characters, "mira", `{"id":"mira","name":"Mira"}`, public),
		activityFixtureRecord(campaign.Characters, "ghost", `{"id":"ghost","name":"Ghost","visibility":"dm"}`, dm),
		activityFixtureRecord(campaign.Companions, "wolf", `{"id":"wolf","name":"Wolf","ownerType":"character","ownerId":"ghost"}`, public),
		activityFixtureRecord(campaign.Mysteries, "cult", `{"id":"cult","name":"Cult","visibility":"dm"}`, dm),
		activityFixtureRecord(campaign.Mysteries, "bell", `{"id":"bell","name":"Bell","related":["cult"],"clues":[
			{"id":"1","text":"","collection":"characters","key":"mira"},
			{"id":"2","text":"Limps","collection":"characters","key":"mira"},
			{"id":"3","text":"","collection":"characters","key":"ghost"},
			{"id":"4","text":"Howls","collection":"companions","key":"wolf"},
			{"id":"5","text":"A note"}]}`, public),
	}
}

func TestCluesAboutHiddenEntriesStayFromPlayers(t *testing.T) {
	t.Parallel()
	service, _ := New(&fakeRepository{snapshot: campaign.Snapshot{Records: cluesFixture()}})
	data, err := service.Dataset(context.Background(), ViewPublic)
	if err != nil {
		t.Fatal(err)
	}
	bell := recordObject(t, data, campaign.Mysteries, "bell")
	if got := clueTexts(bell); got != ">mira|Limps>mira|A note" || len(bell["related"].([]any)) != 0 {
		t.Fatalf("player clues = %s, related = %v", got, bell["related"])
	}
}

func TestPlayersCannotAddCluesAboutHiddenEntries(t *testing.T) {
	t.Parallel()
	for _, target := range []string{`"characters","key":"ghost"`, `"companions","key":"wolf"`, `"characters","key":"missing"`, `"settings","key":"attitudes"`} {
		repository := &fakeRepository{snapshot: campaign.Snapshot{Records: cluesFixture()[:3]}}
		service, _ := New(repository)
		_, err := service.Mutate(context.Background(), MutationAuthority{ActorID: "player", Role: WritePlayer}, []campaign.Mutation{{
			Kind: campaign.Put, Collection: campaign.Mysteries, Key: "new",
			Value: raw(`{"id":"new","name":"New","clues":[{"id":"1","text":"","collection":` + target + `}]}`),
		}})
		if !errors.Is(err, campaign.ErrInvalidRecord) || len(repository.writes) != 0 {
			t.Fatalf("clue about %s = %v", target, err)
		}
	}
}

func TestDeletingAnEntryKeepsWhatItsCluesSay(t *testing.T) {
	t.Parallel()
	for key, want := range map[string]string{
		"mira": "Mira|Limps|>ghost|Howls>wolf|A note",
		// Players could not see this one, so nothing of it may remain.
		"ghost": ">mira|Limps>mira|Howls>wolf|A note",
	} {
		planner := activityPlan(t, cluesFixture(), campaign.Mutation{
			Kind: campaign.Delete, Collection: campaign.Characters, Key: key, ExpectedRevision: 1})
		value, err := objectValue(planner.current[mutationTarget(campaign.Mysteries, "bell")].Value)
		if err != nil {
			t.Fatal(err)
		}
		if got := clueTexts(value); got != want {
			t.Fatalf("clues after deleting %s = %s, want %s", key, got, want)
		}
	}
}
