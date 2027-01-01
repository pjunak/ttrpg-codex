package httpapi

import (
	"net/http"

	addonv3 "github.com/pjunak/ttrpg-codex/contracts/addons/v3"
	"github.com/pjunak/ttrpg-codex/internal/addons/packagemanager"
)

func (s *server) packageCleanup(w http.ResponseWriter, r *http.Request) {
	var result any
	var err error
	switch r.PathValue("operation") {
	case "review":
		var scope packagemanager.CleanupScope
		if !decodeAdminJSON(w, r, &scope) {
			return
		}
		result, err = s.addonLifecycle.PrepareCleanup(r.Context(), scope)
	case "apply":
		var request struct {
			Scope        packagemanager.CleanupScope `json:"scope"`
			ReviewSHA256 string                      `json:"reviewSha256"`
		}
		if !decodeAdminJSON(w, r, &request) {
			return
		}
		if !addonv3.ValidSHA256(request.ReviewSHA256) {
			writeAPIError(w, http.StatusBadRequest, "INVALID_REQUEST", "the current package cleanup fingerprint is required")
			return
		}
		result, err = s.addonLifecycle.Cleanup(r.Context(), request.Scope, request.ReviewSHA256)
	case "retry":
		var request struct{}
		if !decodeAdminJSON(w, r, &request) {
			return
		}
		result, err = s.addonLifecycle.RetryCleanups(r.Context())
	default:
		writeAPIError(w, http.StatusNotFound, "NOT_FOUND", "cleanup operation not found")
		return
	}
	if err != nil {
		s.writeLifecycleError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}
