package httpapi

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"time"

	sessionauth "github.com/pjunak/ttrpg-codex/internal/auth"
)

var ErrInvalidConfig = errors.New("invalid HTTP API configuration")

type Config struct {
	Version                  string
	DB                       *sql.DB
	Logger                   *slog.Logger
	AddonLifecycle           AddonLifecycle
	AddonGitHub              AddonGitHub
	AdminAuthorizer          AdminAuthorizer
	BrowserAddons            BrowserAddonSource
	BrowserAuthorizer        BrowserAuthorizer
	Authentication           *sessionauth.Service
	SecureCookies            bool
	CampaignData             CampaignData
	CampaignMutations        CampaignMutations
	CampaignWriter           CampaignMutationAuthorizer
	CampaignHistory          CampaignHistory
	CampaignEnums            CampaignEnums
	CampaignEnumWriter       CampaignMutationAuthorizer
	CampaignBundles          CampaignBundles
	BackupBundles            BackupBundles
	RecoveryPoints           RecoveryPoints
	BackupAuthorizer         AdminAuthorizer
	Media                    MediaAssets
	MediaAuthorizer          MediaAuthorizer
	Vault                    Vault
	VaultAuthorizer          AdminAuthorizer
	AddonData                AddonData
	AddonDataAuthorizer      AddonDataAuthorizer
	AddonContent             AddonContent
	ContentAuthorizer        BrowserAuthorizer
	BrowserServices          BrowserServices
	BrowserServiceAuthorizer BrowserServiceAuthorizer
	// ClientServices lets signed-in clients that are not add-ons (the Android
	// companion) reach services by contract; it uses BrowserServiceAuthorizer.
	ClientServices  ClientServices
	Events          EventSource
	EventAuthorizer EventAuthorizer
	EventHeartbeat  time.Duration
	// ShuttingDown closes when the host begins shutting down; event streams
	// end so graceful shutdown does not wait for them.
	ShuttingDown <-chan struct{}
	Frontend     fs.FS
}

type server struct {
	version                  string
	db                       *sql.DB
	logger                   *slog.Logger
	addonLifecycle           AddonLifecycle
	addonGitHub              AddonGitHub
	adminAuthorizer          AdminAuthorizer
	browserAddons            BrowserAddonSource
	browserAuthorizer        BrowserAuthorizer
	authentication           *sessionauth.Service
	secureCookies            bool
	campaignData             CampaignData
	campaignMutations        CampaignMutations
	campaignWriter           CampaignMutationAuthorizer
	campaignHistory          CampaignHistory
	campaignEnums            CampaignEnums
	campaignEnumWriter       CampaignMutationAuthorizer
	campaignBundles          CampaignBundles
	backupBundles            BackupBundles
	recoveryPoints           RecoveryPoints
	backupAuthorizer         AdminAuthorizer
	media                    MediaAssets
	mediaAuthorizer          MediaAuthorizer
	vault                    Vault
	vaultAuthorizer          AdminAuthorizer
	addonData                AddonData
	addonDataAuthorizer      AddonDataAuthorizer
	addonContent             AddonContent
	contentAuthorizer        BrowserAuthorizer
	browserServices          BrowserServices
	browserServiceAuthorizer BrowserServiceAuthorizer
	clientServices           ClientServices
	loginLimiter             *loginLimiter
	events                   EventSource
	eventAuthorizer          EventAuthorizer
	eventHeartbeat           time.Duration
	shuttingDown             <-chan struct{}
	frontend                 http.Handler
}

func New(config Config) (http.Handler, error) {
	if (config.AddonLifecycle == nil) != (config.AdminAuthorizer == nil) ||
		config.AddonGitHub != nil && config.AddonLifecycle == nil ||
		(config.BrowserAddons == nil) != (config.BrowserAuthorizer == nil) ||
		(config.CampaignMutations == nil) != (config.CampaignWriter == nil) ||
		config.CampaignHistory != nil && config.CampaignWriter == nil ||
		(config.CampaignEnums == nil) != (config.CampaignEnumWriter == nil) ||
		config.CampaignBundles != nil && config.CampaignEnumWriter == nil ||
		(config.BackupBundles == nil) != (config.BackupAuthorizer == nil) ||
		config.RecoveryPoints != nil && config.Authentication == nil ||
		(config.Media == nil) != (config.MediaAuthorizer == nil) ||
		config.Vault != nil && config.VaultAuthorizer == nil ||
		(config.AddonData == nil) != (config.AddonDataAuthorizer == nil) ||
		(config.AddonContent == nil) != (config.ContentAuthorizer == nil) ||
		(config.BrowserServices == nil) != (config.BrowserServiceAuthorizer == nil) ||
		config.ClientServices != nil && config.BrowserServiceAuthorizer == nil ||
		(config.Events == nil) != (config.EventAuthorizer == nil) ||
		config.EventHeartbeat < 0 || config.EventHeartbeat > 5*time.Minute ||
		config.EventHeartbeat > 0 && config.EventHeartbeat < time.Second {
		return nil, ErrInvalidConfig
	}
	if config.Logger == nil {
		config.Logger = slog.Default()
	}
	frontend, err := newFrontendHandler(config.Frontend)
	if err != nil {
		return nil, err
	}
	s := &server{
		version: config.Version, db: config.DB, logger: config.Logger,
		addonLifecycle: config.AddonLifecycle, adminAuthorizer: config.AdminAuthorizer,
		addonGitHub:   config.AddonGitHub,
		browserAddons: config.BrowserAddons, browserAuthorizer: config.BrowserAuthorizer,
		authentication: config.Authentication, secureCookies: config.SecureCookies,
		campaignData:      config.CampaignData,
		campaignMutations: config.CampaignMutations, campaignWriter: config.CampaignWriter,
		campaignHistory: config.CampaignHistory,
		campaignEnums:   config.CampaignEnums, campaignEnumWriter: config.CampaignEnumWriter,
		campaignBundles: config.CampaignBundles,
		backupBundles:   config.BackupBundles, backupAuthorizer: config.BackupAuthorizer,
		recoveryPoints: config.RecoveryPoints,
		media:          config.Media, mediaAuthorizer: config.MediaAuthorizer,
		vault: config.Vault, vaultAuthorizer: config.VaultAuthorizer,
		addonData: config.AddonData, addonDataAuthorizer: config.AddonDataAuthorizer,
		addonContent: config.AddonContent, contentAuthorizer: config.ContentAuthorizer,
		browserServices:          config.BrowserServices,
		browserServiceAuthorizer: config.BrowserServiceAuthorizer,
		clientServices:           config.ClientServices,
		loginLimiter:             newLoginLimiter(), events: config.Events,
		eventAuthorizer: config.EventAuthorizer, eventHeartbeat: config.EventHeartbeat,
		shuttingDown: config.ShuttingDown, frontend: frontend,
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", s.health)
	mux.HandleFunc("GET /api/version", s.versionInfo)
	if s.authentication != nil {
		s.registerAuthenticationRoutes(mux)
	}
	if s.addonLifecycle != nil {
		s.registerAddonAdminRoutes(mux)
	}
	if s.addonGitHub != nil {
		s.registerAddonGitHubRoutes(mux)
	}
	if s.browserAddons != nil {
		s.registerBrowserAddonRoutes(mux)
	}
	if s.events != nil {
		s.registerEventRoutes(mux)
	}
	if s.campaignData != nil || s.campaignMutations != nil || s.campaignEnums != nil {
		s.registerCampaignRoutes(mux)
	}
	if s.campaignBundles != nil {
		s.registerBundleRoutes(mux)
	}
	if s.backupBundles != nil {
		s.registerBackupRoutes(mux)
	}
	if s.recoveryPoints != nil {
		s.registerRecoveryRoutes(mux)
	}
	if s.media != nil {
		s.registerMediaRoutes(mux)
	}
	if s.vaultAuthorizer != nil {
		s.registerVaultRoutes(mux)
	}
	if s.addonData != nil {
		s.registerAddonDataRoutes(mux)
	}
	if s.addonContent != nil {
		s.registerAddonContentRoutes(mux)
	}
	if s.browserServices != nil {
		s.registerBrowserServiceRoutes(mux)
	}
	if s.clientServices != nil {
		s.registerClientServiceRoutes(mux)
	}
	if s.frontend != nil {
		mux.Handle("GET /", s.frontend)
	}
	handler := http.Handler(mux)
	if s.authentication != nil {
		handler = s.attachSession(handler)
	}
	return handler, nil
}

func (s *server) health(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if s.db == nil || s.db.PingContext(ctx) != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"status": "unavailable",
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"version": s.version,
	})
}

func (s *server) versionInfo(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"version": s.version,
		"runtime": "go",
	})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

// largeTransferTimeout bounds media and add-on package transfers, which can
// outlast the server-wide read and write timeouts on a slow connection.
const largeTransferTimeout = 15 * time.Minute

// extendDeadlines lifts the server-wide read and write timeouts for one
// request. Recorders without deadline support are left as they are.
func extendDeadlines(w http.ResponseWriter, duration time.Duration) error {
	controller := http.NewResponseController(w)
	until := time.Now().Add(duration)
	for _, extend := range []func(time.Time) error{controller.SetReadDeadline, controller.SetWriteDeadline} {
		if err := extend(until); err != nil && !errors.Is(err, http.ErrNotSupported) {
			return err
		}
	}
	return nil
}
