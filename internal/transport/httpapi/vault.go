package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strconv"

	"github.com/pjunak/ttrpg-codex/internal/vaultfolder"
)

// Vault reads the DM's Obsidian vault from a folder the host can see.
type Vault interface {
	List(context.Context) ([]vaultfolder.File, error)
	Read(string) ([]byte, error)
}

func (s *server) registerVaultRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/vault", s.listVault)
	mux.HandleFunc("GET /api/vault/file", s.readVaultFile)
}

// authorizeVault lets only the DM learn whether the host has a vault.
func (s *server) authorizeVault(w http.ResponseWriter, r *http.Request) bool {
	w.Header().Set("Cache-Control", "no-store")
	if err := s.vaultAuthorizer(r); err != nil {
		writeAPIError(w, http.StatusForbidden, "FORBIDDEN", "DM authorization is required")
		return false
	}
	if s.vault == nil {
		writeAPIError(w, http.StatusNotFound, "VAULT_NOT_CONFIGURED", "this host has no vault folder")
		return false
	}
	return true
}

func (s *server) listVault(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeVault(w, r) {
		return
	}
	files, err := s.vault.List(r.Context())
	if err != nil {
		s.writeVaultFailure(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"contractVersion": "vault-listing.v1", "files": files})
}

func (s *server) readVaultFile(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeVault(w, r) {
		return
	}
	body, err := s.vault.Read(r.URL.Query().Get("path"))
	if err != nil {
		s.writeVaultFailure(w, err)
		return
	}
	// The browser decides the type from the name; nothing here may run as a page.
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", "attachment")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Length", strconv.Itoa(len(body)))
	_, _ = w.Write(body)
}

func (s *server) writeVaultFailure(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, vaultfolder.ErrNotFound):
		writeAPIError(w, http.StatusNotFound, "NOT_FOUND", "vault file was not found")
	case errors.Is(err, vaultfolder.ErrTooLarge):
		writeAPIError(w, http.StatusRequestEntityTooLarge, "VAULT_TOO_LARGE", "the vault or file is too large")
	default:
		s.logger.Warn("vault read failed", "error", err)
		writeAPIError(w, http.StatusServiceUnavailable, "VAULT_UNAVAILABLE", "the vault folder cannot be read")
	}
}
