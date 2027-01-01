package httpapi

import (
	"net/http"

	addonv3 "github.com/pjunak/ttrpg-codex/contracts/addons/v3"
	"github.com/pjunak/ttrpg-codex/internal/addons/packagemanager"
)

func (s *server) resolveAddonUpdate(w http.ResponseWriter, r *http.Request) {
	id, ok := pathResourceID(w, r, "reviewID")
	if !ok {
		return
	}
	switch r.PathValue("updateOperation") {
	case "saved-data":
		var input struct{}
		if !decodeAdminJSON(w, r, &input) {
			return
		}
		review, err := s.addonLifecycle.PrepareUpdateDataReview(r.Context(), id)
		if err != nil {
			s.writeLifecycleError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, review)
	case "resolve":
		var input packagemanager.UpdateResolution
		if !decodeAdminJSON(w, r, &input) {
			return
		}
		if !addonv3.ValidSHA256(input.ProposalSHA256) || !addonv3.ValidSHA256(input.SchemaReviewSHA256) || input.SchemaReviewID == "" || len(input.SchemaReviewID) > 128 || (input.Action != "heal" && input.Action != "remove") {
			writeAPIError(w, http.StatusBadRequest, "INVALID_REQUEST", "the exact update review and a saved-data action are required")
			return
		}
		result, err := s.addonLifecycle.ResolveAndActivate(r.Context(), id, input)
		if err != nil {
			s.writeLifecycleError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, result)
	case "cancel":
		var input struct{}
		if !decodeAdminJSON(w, r, &input) {
			return
		}
		if err := s.addonLifecycle.CancelActivationReview(r.Context(), id); err != nil {
			s.writeLifecycleError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"cancelled": true})
	default:
		http.NotFound(w, r)
	}
}
