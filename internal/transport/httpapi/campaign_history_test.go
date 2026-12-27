package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pjunak/ttrpg-codex/internal/application/campaigndata"
	sessionauth "github.com/pjunak/ttrpg-codex/internal/auth"
	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
)

type recordingHistory struct {
	role      campaigndata.ViewRole
	key       string
	authority campaigndata.MutationAuthority
	request   campaigndata.RestoreRequest
	err       error
}

func (history *recordingHistory) Entry(
	_ context.Context, role campaigndata.ViewRole, collection campaign.Collection, key string,
) ([]campaigndata.EntryVersion, error) {
	history.role, history.key = role, string(collection)+":"+key
	return []campaigndata.EntryVersion{}, history.err
}

func (history *recordingHistory) Deleted(_ context.Context, role campaigndata.ViewRole) ([]campaigndata.DeletedEntry, error) {
	history.role = role
	return []campaigndata.DeletedEntry{}, history.err
}

func (history *recordingHistory) Restore(
	_ context.Context, authority campaigndata.MutationAuthority, request campaigndata.RestoreRequest,
) (campaign.Commit, error) {
	history.authority, history.request = authority, request
	return campaign.Commit{ID: 4}, history.err
}

func TestCampaignHistoryServesSignedInReadersByRole(t *testing.T) {
	t.Parallel()
	history := &recordingHistory{}
	handler, err := New(Config{
		Logger: slog.New(slog.DiscardHandler), CampaignMutations: &recordingCampaignMutations{}, CampaignHistory: history,
		CampaignWriter: func(r *http.Request) (campaigndata.MutationAuthority, error) {
			if r.Header.Get(csrfHeaderName) == "" {
				return campaigndata.MutationAuthority{}, errAuthorizationRequired
			}
			return campaigndata.MutationAuthority{ActorID: "session:player", Role: campaigndata.WritePlayer}, nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	send := func(method, path, body string, role sessionauth.Role, csrf bool) *httptest.ResponseRecorder {
		request := httptest.NewRequest(method, path, strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		if role != "" {
			request = request.WithContext(sessionauth.WithActor(request.Context(), sessionauth.Actor{SessionID: "session", Role: role}))
		}
		if csrf {
			request.Header.Set(csrfHeaderName, "token")
		}
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		return response
	}
	const entry, deleted = "/api/campaign/history/historicalEvents/old%2Fwar", "/api/campaign/deleted"
	for _, path := range []string{entry, deleted} {
		if response := send(http.MethodGet, path, "", "", false); response.Code != http.StatusForbidden {
			t.Fatalf("signed-out %s = %d", path, response.Code)
		}
	}
	if response := send(http.MethodGet, entry, "", sessionauth.RolePlayer, false); response.Code != http.StatusOK ||
		history.role != campaigndata.ViewPublic || history.key != "historicalEvents:old/war" {
		t.Fatalf("player history = %d %s, %+v", response.Code, response.Body, history)
	}
	if response := send(http.MethodGet, deleted, "", sessionauth.RoleDM, false); response.Code != http.StatusOK || history.role != campaigndata.ViewDM {
		t.Fatalf("DM deletions = %d, %s", response.Code, history.role)
	}
	const restore = "/api/campaign/history/restore"
	const body = `{"contractVersion":"campaign-restore.v1","collection":"events","key":"war","revision":2,"expectedRevision":5}`
	if response := send(http.MethodPost, restore, body, sessionauth.RolePlayer, false); response.Code != http.StatusForbidden {
		t.Fatalf("restore without CSRF = %d", response.Code)
	}
	want := campaigndata.RestoreRequest{Collection: campaign.Events, Key: "war", Revision: 2, ExpectedRevision: 5}
	if response := send(http.MethodPost, restore, body, sessionauth.RolePlayer, true); response.Code != http.StatusOK ||
		history.request != want || history.authority.Role != campaigndata.WritePlayer ||
		!strings.Contains(response.Body.String(), `"commitId":4`) {
		t.Fatalf("restore = %d %s, %+v", response.Code, response.Body, history.request)
	}
	history.err = campaigndata.ErrVersionMissing
	if response := send(http.MethodPost, restore, body, sessionauth.RolePlayer, true); response.Code != http.StatusNotFound ||
		!strings.Contains(response.Body.String(), "VERSION_NOT_FOUND") {
		t.Fatalf("missing version = %d %s", response.Code, response.Body)
	}
}
