package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/pjunak/ttrpg-codex/internal/addons/datalifecycle"
)

type recordingSchemaRecovery struct {
	recordingLifecycle
	calls int
	err   error
}

func (l *recordingSchemaRecovery) SchemaReviewRecovery(context.Context, string) ([]byte, error) {
	l.calls++
	return []byte(`{"private":"snapshot"}`), l.err
}

func TestSchemaReviewRecoveryBoundary(t *testing.T) {
	const path = "/api/admin/addon-schema-reviews/review/recovery"
	l := &recordingSchemaRecovery{}
	handler := newAdminHandler(t, l, func(*http.Request) error { return nil })
	result := serveAdminRequest(handler, "GET", path, "")
	if result.Code != 200 || l.calls != 1 || result.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("download: %d %s", result.Code, result.Body.String())
	}
	l.err = datalifecycle.ErrUpgradeNotFound
	if result = serveAdminRequest(handler, "GET", path, ""); result.Code != 404 {
		t.Fatalf("missing review: %d", result.Code)
	}
	denied := &recordingSchemaRecovery{}
	handler = newAdminHandler(t, denied, func(*http.Request) error { return errors.New("private auth") })
	result = serveAdminRequest(handler, "GET", path, "")
	if result.Code != 403 || denied.calls != 0 || strings.Contains(result.Body.String(), "private auth") {
		t.Fatal("authorization bypass")
	}
}
