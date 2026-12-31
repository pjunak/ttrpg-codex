package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pjunak/ttrpg-codex/internal/addons/packagemanager"
	"github.com/pjunak/ttrpg-codex/internal/application/campaigndata"
	"github.com/pjunak/ttrpg-codex/internal/application/campaignimport"
	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
)

type bundleStub struct {
	err       error
	actorID   string
	document  string
	committed string
}

func (stub *bundleStub) Preview(_ context.Context, actorID string, document json.RawMessage) (campaignimport.Preview, error) {
	stub.actorID, stub.document = actorID, string(document)
	return campaignimport.Preview{ContractVersion: "campaign-bundle-review.v1", Token: "token"}, stub.err
}
func (stub *bundleStub) Commit(_ context.Context, _, token string) (campaignimport.Receipt, error) {
	stub.committed = token
	return campaignimport.Receipt{Writes: 2}, stub.err
}
func (stub *bundleStub) Cancel(string, string) error { return stub.err }

func TestCampaignBundleRoutes(t *testing.T) {
	t.Parallel()
	stub := &bundleStub{}
	allowed := true
	handler, err := New(Config{
		Logger: slog.New(slog.DiscardHandler), CampaignBundles: stub, CampaignEnums: &recordingCampaignEnums{},
		CampaignEnumWriter: func(*http.Request) (campaigndata.MutationAuthority, error) {
			if !allowed {
				return campaigndata.MutationAuthority{}, errAuthorizationRequired
			}
			return campaigndata.MutationAuthority{ActorID: "session:dm", Role: campaigndata.WriteDM}, nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	send := func(action, body string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodPost, "/api/campaign/bundles/"+action, strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		return response
	}
	const preview = `{"contractVersion":"campaign-bundle-preview.v1","document":{"format":"x"}}`
	const commit = `{"contractVersion":"campaign-bundle-commit.v1","token":"token"}`

	if response := send("preview", preview); response.Code != 200 || stub.document != `{"format":"x"}` ||
		stub.actorID != "session:dm" {
		t.Fatalf("preview = %d %s, actor %q", response.Code, response.Body, stub.actorID)
	}
	if response := send("commit", commit); response.Code != 200 || stub.committed != "token" ||
		!strings.Contains(response.Body.String(), `"writes":2`) {
		t.Fatalf("commit = %d %s", response.Code, response.Body)
	}
	if response := send("cancel", strings.Replace(commit, "commit", "cancel", 1)); response.Code != 204 {
		t.Fatalf("cancel = %d %s", response.Code, response.Body)
	}
	if response := send("commit", preview); response.Code != 400 {
		t.Fatalf("wrong contract = %d", response.Code)
	}

	rpc := func(kind string) error {
		return workerrpc.NewRPCError(workerrpc.JSONRPCApplication, kind, "private or not", false, nil)
	}
	for name, test := range map[string]struct {
		err    error
		status int
		kind   string
	}{
		"expired":        {rpc(workerrpc.KindNotFound), 409, "CONFLICT"},
		"changed":        {rpc(workerrpc.KindConflict), 409, "CONFLICT"},
		"invalid":        {rpc(workerrpc.KindValidationFailed), 400, "INVALID_BUNDLE"},
		"refused":        {&campaignimport.Refusal{Reason: errors.New("hero: wrong")}, 400, "hero: wrong"},
		"missing add-on": {packagemanager.ErrNotActive, 400, "INVALID_BUNDLE"},
		"fault":          {context.DeadlineExceeded, 500, "INTERNAL"},
	} {
		stub.err = test.err
		if response := send("commit", commit); response.Code != test.status || !strings.Contains(response.Body.String(), test.kind) {
			t.Errorf("%s = %d %s", name, response.Code, response.Body)
		}
	}

	allowed = false
	for _, action := range []string{"preview", "commit", "cancel"} {
		if response := send(action, preview); response.Code != 403 {
			t.Errorf("%s by a player = %d", action, response.Code)
		}
	}
}
