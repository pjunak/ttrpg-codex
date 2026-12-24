package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pjunak/ttrpg-codex/internal/vaultfolder"
)

type fixedVault struct {
	reads []string
	err   error
}

func (vault *fixedVault) List(context.Context) ([]vaultfolder.File, error) {
	if vault.err != nil {
		return nil, vault.err
	}
	return []vaultfolder.File{{Path: "People/Ryn.md", Size: 4, Properties: "type: character"}}, nil
}

func (vault *fixedVault) Read(name string) ([]byte, error) {
	vault.reads = append(vault.reads, name)
	return []byte("<b>Text</b>"), vault.err
}

func vaultRequest(t *testing.T, vault Vault, dm bool, target string) *httptest.ResponseRecorder {
	t.Helper()
	handler, err := New(Config{
		Logger: slog.New(slog.DiscardHandler), Vault: vault,
		VaultAuthorizer: func(*http.Request) error {
			if dm {
				return nil
			}
			return errAuthorizationRequired
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, target, nil))
	return response
}

func TestVaultIsReadByTheDMOnly(t *testing.T) {
	t.Parallel()
	vault := &fixedVault{}
	const file = "/api/vault/file?path=People%2FRyn.md"
	for _, target := range []string{"/api/vault", file} {
		if response := vaultRequest(t, vault, false, target); response.Code != http.StatusForbidden {
			t.Errorf("%s for a player = %d", target, response.Code)
		}
		// A player cannot tell a host with a vault from one without.
		if response := vaultRequest(t, nil, false, target); response.Code != http.StatusForbidden {
			t.Errorf("%s without a vault for a player = %d", target, response.Code)
		}
		if response := vaultRequest(t, nil, true, target); response.Code != http.StatusNotFound ||
			!strings.Contains(response.Body.String(), "VAULT_NOT_CONFIGURED") {
			t.Errorf("%s without a vault = %d %s", target, response.Code, response.Body)
		}
	}
	if len(vault.reads) != 0 {
		t.Fatalf("refused requests read %v", vault.reads)
	}

	listing := vaultRequest(t, vault, true, "/api/vault")
	if listing.Code != http.StatusOK || strings.TrimSpace(listing.Body.String()) !=
		`{"contractVersion":"vault-listing.v1","files":[{"path":"People/Ryn.md","size":4,"properties":"type: character"}]}` {
		t.Errorf("listing = %d %s", listing.Code, listing.Body)
	}
	note := vaultRequest(t, vault, true, file)
	if note.Code != http.StatusOK || note.Body.String() != "<b>Text</b>" || vault.reads[0] != "People/Ryn.md" ||
		note.Header().Get("Content-Type") != "application/octet-stream" ||
		note.Header().Get("X-Content-Type-Options") != "nosniff" || note.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("note = %d %v %s", note.Code, note.Header(), note.Body)
	}
}

func TestVaultFailuresAreNamed(t *testing.T) {
	t.Parallel()
	for err, want := range map[error]int{
		vaultfolder.ErrNotFound: http.StatusNotFound, vaultfolder.ErrTooLarge: http.StatusRequestEntityTooLarge,
		vaultfolder.ErrUnavailable: http.StatusServiceUnavailable,
	} {
		if response := vaultRequest(t, &fixedVault{err: err}, true, "/api/vault/file?path=Ryn.md"); response.Code != want {
			t.Errorf("%v = %d, want %d", err, response.Code, want)
		}
	}
}

func TestVaultRequiresAnAuthorizer(t *testing.T) {
	t.Parallel()
	if _, err := New(Config{Vault: &fixedVault{}}); err != ErrInvalidConfig {
		t.Fatalf("vault without authorizer error = %v", err)
	}
}
