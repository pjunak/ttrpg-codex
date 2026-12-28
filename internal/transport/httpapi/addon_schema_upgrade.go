package httpapi

import (
	"context"
	"net/http"

	"github.com/pjunak/ttrpg-codex/internal/addons/datalifecycle"
	"github.com/pjunak/ttrpg-codex/internal/addons/packagemanager"
)

type addonSchemaRecovery interface {
	SchemaReviewRecovery(context.Context, string) ([]byte, error)
}

var _ addonSchemaRecovery = (*packagemanager.Manager)(nil)

func (s *server) addonSchemaReviewRecovery(w http.ResponseWriter, r *http.Request) {
	recovery, ok := s.addonLifecycle.(addonSchemaRecovery)
	if !ok {
		s.writeLifecycleError(w, r, datalifecycle.ErrUpgradeUnavailable)
		return
	}
	id, ok := pathResourceID(w, r, "reviewID")
	if !ok {
		return
	}
	raw, err := recovery.SchemaReviewRecovery(r.Context(), id)
	if err != nil {
		s.writeLifecycleError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="addon-schema-recovery.json"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(raw)
}
