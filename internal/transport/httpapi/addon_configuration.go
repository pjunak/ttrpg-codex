package httpapi

import (
	"net/http"

	addonv3 "github.com/pjunak/ttrpg-codex/contracts/addons/v3"
	"github.com/pjunak/ttrpg-codex/internal/addons/packagemanager"
)

func (s *server) rulesPolicy(w http.ResponseWriter, r *http.Request) {
	if r.URL.RawQuery != "" {
		writeAPIError(w, http.StatusBadRequest, "INVALID_REQUEST", "query parameters are not supported")
		return
	}
	result, err := s.addonLifecycle.RulesPolicy(r.Context())
	if err != nil {
		s.writeLifecycleError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *server) setSourcePolicy(w http.ResponseWriter, r *http.Request) {
	var plan packagemanager.SourcePolicyPlan
	if !decodeAdminJSON(w, r, &plan) {
		return
	}
	if plan.ExpectedRevision < 1 || !addonv3.ValidSHA256(plan.ExpectedGraphRevision) || plan.Enabled == nil {
		writeAPIError(w, http.StatusBadRequest, "INVALID_REQUEST", "revision, graph revision and enabled sources are required")
		return
	}
	result, err := s.addonLifecycle.SetSourcePolicy(r.Context(), plan)
	if err != nil {
		s.writeLifecycleError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *server) serviceSelections(w http.ResponseWriter, r *http.Request) {
	if r.URL.RawQuery != "" {
		writeAPIError(w, http.StatusBadRequest, "INVALID_REQUEST", "query parameters are not supported")
		return
	}
	result, err := s.addonLifecycle.ServiceSelections(r.Context())
	if err != nil {
		s.writeLifecycleError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *server) setServiceSelection(w http.ResponseWriter, r *http.Request) {
	var plan packagemanager.ServiceSelectionPlan
	if !decodeAdminJSON(w, r, &plan) {
		return
	}
	if plan.ExpectedRevision < 1 || !addonv3.ValidSHA256(plan.ExpectedGraphRevision) || !addonv3.ValidSHA256(plan.GenerationID) || plan.ExpectedBindingRevision < 0 || plan.ProviderAddonIDs == nil {
		writeAPIError(w, http.StatusBadRequest, "INVALID_REQUEST", "current revisions, generation and provider selections are required")
		return
	}
	result, err := s.addonLifecycle.SetServiceSelection(r.Context(), plan)
	if err != nil {
		s.writeLifecycleError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}
