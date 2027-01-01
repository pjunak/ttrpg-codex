package httpapi

import (
	"net/http"
)

func (s *server) addonSchemaReviewRecovery(w http.ResponseWriter, r *http.Request) {
	id, ok := pathResourceID(w, r, "reviewID")
	if !ok {
		return
	}
	raw, err := s.addonLifecycle.SchemaReviewRecovery(r.Context(), id)
	if err != nil {
		s.writeLifecycleError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="addon-schema-s.addonLifecycle.json"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(raw)
}
