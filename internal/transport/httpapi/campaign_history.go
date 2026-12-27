package httpapi

import (
	"net/http"

	"github.com/pjunak/ttrpg-codex/internal/application/campaigndata"
	sessionauth "github.com/pjunak/ttrpg-codex/internal/auth"
	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
)

const (
	historyContractVersion = "campaign-history.v1"
	deletedContractVersion = "campaign-deleted.v1"
	restoreContractVersion = "campaign-restore.v1"
)

// historyRole answers for signed-in readers only: the history is an editing
// tool, not a part of the published campaign.
func historyRole(w http.ResponseWriter, r *http.Request) (campaigndata.ViewRole, bool) {
	actor, ok := sessionauth.ActorFromContext(r.Context())
	if !ok {
		writeAPIError(w, http.StatusForbidden, "FORBIDDEN", "sign in to see the campaign history")
		return "", false
	}
	if r.URL.RawQuery != "" {
		writeAPIError(w, http.StatusBadRequest, "INVALID_REQUEST", "campaign history query parameters are not supported")
		return "", false
	}
	if actor.Role == sessionauth.RoleDM {
		return campaigndata.ViewDM, true
	}
	return campaigndata.ViewPublic, true
}

func (s *server) campaignEntryHistory(w http.ResponseWriter, r *http.Request) {
	role, ok := historyRole(w, r)
	if !ok {
		return
	}
	useGzip, ok := answerEncoding(w, r, "campaign history")
	if !ok {
		return
	}
	collection, key := campaign.Collection(r.PathValue("collection")), r.PathValue("key")
	versions, err := s.campaignHistory.Entry(r.Context(), role, collection, key)
	if err != nil {
		s.writeCampaignMutationError(w, r, err)
		return
	}
	writeAnswer(w, r, map[string]any{
		"contractVersion": historyContractVersion, "collection": collection, "key": key, "versions": versions,
	}, useGzip)
}

func (s *server) campaignDeletedEntries(w http.ResponseWriter, r *http.Request) {
	role, ok := historyRole(w, r)
	if !ok {
		return
	}
	entries, err := s.campaignHistory.Deleted(r.Context(), role)
	if err != nil {
		s.writeCampaignMutationError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"contractVersion": deletedContractVersion, "entries": entries})
}

func (s *server) campaignRestoreEntry(w http.ResponseWriter, r *http.Request) {
	authority, err := s.campaignWriter(r)
	if err != nil {
		writeAPIError(w, http.StatusForbidden, "FORBIDDEN", "campaign write authorization is required")
		return
	}
	var request struct {
		ContractVersion  string              `json:"contractVersion"`
		Collection       campaign.Collection `json:"collection"`
		Key              string              `json:"key"`
		Revision         int64               `json:"revision"`
		ExpectedRevision int64               `json:"expectedRevision"`
	}
	if !decodeBoundedJSON(w, r, &request, 8<<10, "campaign restore") {
		return
	}
	if request.ContractVersion != restoreContractVersion || request.Revision < 1 || request.ExpectedRevision < 1 {
		writeAPIError(w, http.StatusBadRequest, "INVALID_REQUEST", "campaign restore contract is invalid")
		return
	}
	commit, err := s.campaignHistory.Restore(r.Context(), authority, campaigndata.RestoreRequest{
		Collection: request.Collection, Key: request.Key,
		Revision: request.Revision, ExpectedRevision: request.ExpectedRevision,
	})
	if err != nil {
		s.writeCampaignMutationError(w, r, err)
		return
	}
	writeCampaignCommit(w, commit)
}
