package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/pjunak/ttrpg-codex/internal/addons/packagemanager"
	"github.com/pjunak/ttrpg-codex/internal/application/campaigndata"
	"github.com/pjunak/ttrpg-codex/internal/application/campaignimport"
	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
)

const (
	bundlePreviewVersion = "campaign-bundle-preview.v1"
	bundleCommitVersion  = "campaign-bundle-commit.v1"
	bundleCancelVersion  = "campaign-bundle-cancel.v1"
	// A bundle of 2 MiB and the envelope around it.
	maximumBundleBody = 2<<20 + 1<<10
	bundleTimeout     = 30 * time.Second
)

// CampaignBundles reviews and creates the entries of a campaign bundle file.
type CampaignBundles interface {
	Preview(context.Context, campaignimport.Owner, json.RawMessage) (campaignimport.Preview, error)
	Commit(context.Context, campaignimport.Owner, string) (campaignimport.Receipt, error)
	Cancel(campaignimport.Owner, string) error
}

func (s *server) registerBundleRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/campaign/bundles/preview", s.previewBundle)
	mux.HandleFunc("POST /api/campaign/bundles/commit", s.commitBundle)
	mux.HandleFunc("POST /api/campaign/bundles/cancel", s.cancelBundle)
}

// bundleRequest reads a DM's request; a false result has been answered.
func (s *server) bundleRequest(w http.ResponseWriter, r *http.Request, request any) (campaigndata.MutationAuthority, bool) {
	w.Header().Set("Cache-Control", "no-store")
	authority, err := s.campaignEnumWriter(r)
	if err != nil {
		writeAPIError(w, http.StatusForbidden, "FORBIDDEN", "DM authorization is required")
		return authority, false
	}
	return authority, decodeBoundedJSON(w, r, request, maximumBundleBody, "campaign bundle")
}

func (s *server) previewBundle(w http.ResponseWriter, r *http.Request) {
	var request struct {
		ContractVersion string          `json:"contractVersion"`
		Document        json.RawMessage `json:"document"`
	}
	authority, ok := s.bundleRequest(w, r, &request)
	if !ok {
		return
	}
	if request.ContractVersion != bundlePreviewVersion || len(request.Document) == 0 {
		writeAPIError(w, http.StatusBadRequest, "INVALID_REQUEST", "campaign bundle contract is invalid")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), bundleTimeout)
	defer cancel()
	preview, err := s.campaignBundles.Preview(ctx, campaignimport.Owner{ActorID: authority.ActorID}, request.Document)
	if err != nil {
		s.writeBundleFailure(w, err)
		return
	}
	writeJSON(w, http.StatusOK, preview)
}

type bundleTokenRequest struct {
	ContractVersion string `json:"contractVersion"`
	Token           string `json:"token"`
}

func (s *server) commitBundle(w http.ResponseWriter, r *http.Request) {
	var request bundleTokenRequest
	authority, ok := s.bundleRequest(w, r, &request)
	if !ok {
		return
	}
	if request.ContractVersion != bundleCommitVersion {
		writeAPIError(w, http.StatusBadRequest, "INVALID_REQUEST", "campaign bundle contract is invalid")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), bundleTimeout)
	defer cancel()
	receipt, err := s.campaignBundles.Commit(ctx, campaignimport.Owner{ActorID: authority.ActorID}, request.Token)
	if err != nil {
		s.writeBundleFailure(w, err)
		return
	}
	writeJSON(w, http.StatusOK, receipt)
}

func (s *server) cancelBundle(w http.ResponseWriter, r *http.Request) {
	var request bundleTokenRequest
	authority, ok := s.bundleRequest(w, r, &request)
	if !ok {
		return
	}
	if request.ContractVersion != bundleCancelVersion {
		writeAPIError(w, http.StatusBadRequest, "INVALID_REQUEST", "campaign bundle contract is invalid")
		return
	}
	// A review that expired or was used is as gone as a cancelled one.
	_ = s.campaignBundles.Cancel(campaignimport.Owner{ActorID: authority.ActorID}, request.Token)
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) writeBundleFailure(w http.ResponseWriter, err error) {
	var refusal *campaignimport.Refusal
	var failure *workerrpc.RPCError
	switch {
	case errors.As(err, &refusal):
		writeAPIError(w, http.StatusBadRequest, "INVALID_BUNDLE", oneLine(refusal.Reason.Error(), maximumBrowserServiceIssue))
		return
	case errors.Is(err, packagemanager.ErrNotActive):
		writeAPIError(w, http.StatusBadRequest, "INVALID_BUNDLE", "it needs an add-on that is not installed or not running")
		return
	case errors.As(err, &failure) && failure.Data != nil:
		switch failure.Data.Kind {
		case workerrpc.KindConflict, workerrpc.KindNotFound:
			writeAPIError(w, http.StatusConflict, "CONFLICT", "the campaign changed or the review expired")
			return
		case workerrpc.KindInvalidRequest, workerrpc.KindValidationFailed:
			reason := browserServiceIssue(failure.Data.Details).Text
			if reason == "" {
				reason = failure.Message
			}
			writeAPIError(w, http.StatusBadRequest, "INVALID_BUNDLE", oneLine(reason, maximumBrowserServiceIssue))
			return
		}
	}
	s.logger.Error("campaign bundle failed", "error", err)
	writeAPIError(w, http.StatusInternalServerError, "INTERNAL", "the campaign bundle could not be processed")
}
