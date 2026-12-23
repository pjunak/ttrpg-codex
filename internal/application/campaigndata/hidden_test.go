package campaigndata

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
)

func hiddenLinkRecords(description string) []campaign.Record {
	body, _ := json.Marshal(map[string]any{"id": "town", "name": "Radov", "description": description})
	return []campaign.Record{
		{Collection: campaign.Locations, Key: "town", Revision: 1, Visibility: campaign.VisibilityPublic, Value: body},
		{Collection: campaign.Characters, Key: "baron-1", Revision: 1, Visibility: campaign.VisibilityDM,
			Value: raw(`{"id":"baron-1","name":"Čerň Baron","title":"Pán hor","visibility":"dm"}`)},
		{Collection: campaign.Characters, Key: "vera-dm", Revision: 1, Visibility: campaign.VisibilityDM,
			Value: raw(`{"id":"vera-dm","name":"Vera","title":"Kapitán","visibility":"dm"}`)},
		{Collection: campaign.Characters, Key: "vera", Revision: 1, Visibility: campaign.VisibilityPublic,
			Value: raw(`{"id":"vera","name":"Vera","title":"Kapitán"}`)},
		{Collection: campaign.Characters, Key: "warden", Revision: 1, Visibility: campaign.VisibilityDM,
			Value: raw(`{"id":"warden","title":"Strážce brány","visibility":"dm"}`)},
		{Collection: campaign.HistoricalEvents, Key: "old war", Revision: 1, Visibility: campaign.VisibilityDM,
			Value: raw(`{"id":"old war","name":"The War","visibility":"dm"}`)},
		{Collection: campaign.Companions, Key: "wolf", Revision: 1, Visibility: campaign.VisibilityPublic,
			Value: raw(`{"id":"wolf","name":"Fang","ownerType":"character","ownerId":"baron-1"}`)},
	}
}

func TestPublicTextShowsLinksToHiddenRecordsAsPlainWords(t *testing.T) {
	t.Parallel()
	for source, want := range map[string]string{
		"[[Čerň Baron]] rules":                           "Čerň Baron rules",
		"[[cern  BARON]]":                                "cern  BARON",
		"[[Čerň Baron|characters]]":                      "Čerň Baron",
		"[[a cloaked man|characters:baron-1]]":           "a cloaked man",
		"[[a cloaked man|Character: baron-1]]":           "a cloaked man",
		"[[the war|history:old war]]":                    "the war",
		"[[his wolf|companions:wolf]]":                   "his wolf",
		"[him](/characters/baron-1)":                     "him",
		"[war](/history/old%20war#start \"note\")":       "war",
		"[[Vera]] and [[Vera|characters:vera]]":          "[[Vera]] and [[Vera|characters:vera]]",
		"[[Nobody]] [[Shield|spell:shield]]":             "[[Nobody]] [[Shield|spell:shield]]",
		"[[pan HOR]] [[Pán hor|character]]":              "pan HOR Pán hor",
		"[[Strážce brány]] [[strazce BRANY|characters]]": "Strážce brány strazce BRANY",
		"[[Kapitán]] [[Pán hor|locations]]":              "[[Kapitán]] [[Pán hor|locations]]",
		"[[Čerň Baron|locations]]":                       "[[Čerň Baron|locations]]",
		"[site](https://example.com) [map](/map/world)":  "[site](https://example.com) [map](/map/world)",
	} {
		service, _ := New(&fakeRepository{snapshot: campaign.Snapshot{Records: hiddenLinkRecords(source)}})
		public, err := service.Dataset(context.Background(), ViewPublic)
		if err != nil {
			t.Fatal(err)
		}
		if got := recordObject(t, public, campaign.Locations, "town")["description"]; got != want {
			t.Errorf("public text of %q = %q, want %q", source, got, want)
		}
		if body, _ := json.Marshal(public); strings.Contains(string(body), "baron-1") {
			t.Errorf("hidden key reached the public projection of %q", source)
		}
		dm, _ := service.Dataset(context.Background(), ViewDM)
		if got := recordObject(t, dm, campaign.Locations, "town")["description"]; got != source {
			t.Errorf("DM text of %q changed to %q", source, got)
		}
	}
}

func TestPlayerSaveKeepsHiddenLinksInUnchangedLines(t *testing.T) {
	t.Parallel()
	repository := &fakeRepository{snapshot: campaign.Snapshot{Records: hiddenLinkRecords(
		"First [[Čerň Baron]].\nSecond [[him|characters:baron-1]].",
	)}}
	service, _ := New(repository)
	if _, err := service.Mutate(context.Background(), MutationAuthority{ActorID: "player", Role: WritePlayer}, []campaign.Mutation{{
		Kind: campaign.Put, Collection: campaign.Locations, Key: "town", ExpectedRevision: 1,
		Value: raw(`{"id":"town","name":"First Čerň Baron.","description":"First Čerň Baron.\nSecond him, edited.\nThird."}`),
	}}); err != nil {
		t.Fatal(err)
	}
	saved := mutationObject(t, repository.writes[0].Mutations, campaign.Locations, "town")
	if saved["description"] != "First [[Čerň Baron]].\nSecond him, edited.\nThird." || saved["name"] != "First Čerň Baron." {
		t.Fatalf("saved text = %#v", saved)
	}
}
