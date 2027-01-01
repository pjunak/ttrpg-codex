package httpapi

import (
	"net/http"

	addonv3 "github.com/pjunak/ttrpg-codex/contracts/addons/v3"
)

func (s *server) reviewAddonDisable(w http.ResponseWriter, r *http.Request) {
	addonID, ok := pathResourceID(w, r, "addonID")
	if !ok {
		return
	}
	var request struct{}
	if !decodeAdminJSON(w, r, &request) {
		return
	}
	result, err := s.addonLifecycle.PrepareDisable(r.Context(), addonID)
	if err != nil {
		s.writeLifecycleError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}
func (s *server) disableAddonReviewed(w http.ResponseWriter, r *http.Request) {
	addonID, ok := pathResourceID(w, r, "addonID")
	if !ok {
		return
	}
	var request struct {
		ReviewSHA256 string `json:"reviewSha256"`
	}
	if !decodeAdminJSON(w, r, &request) {
		return
	}
	if !addonv3.ValidSHA256(request.ReviewSHA256) {
		writeAPIError(w, 400, "INVALID_REQUEST", "the current disable review fingerprint is required")
		return
	}
	result, err := s.addonLifecycle.DisableReviewed(r.Context(), addonID, request.ReviewSHA256)
	if err != nil {
		s.writeLifecycleError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}
