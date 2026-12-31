package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"github.com/pjunak/ttrpg-codex/internal/addons/githubsource"
	"github.com/pjunak/ttrpg-codex/internal/addons/packageinspect"
	"github.com/pjunak/ttrpg-codex/internal/addons/packagemanager"
	"github.com/pjunak/ttrpg-codex/internal/addons/requestcontext"
	"github.com/pjunak/ttrpg-codex/internal/addons/servicebroker"
	"github.com/pjunak/ttrpg-codex/internal/addons/workerbroker"
	"github.com/pjunak/ttrpg-codex/internal/addons/workerhost"
	"github.com/pjunak/ttrpg-codex/internal/addons/workersupervisor"
	"github.com/pjunak/ttrpg-codex/internal/application/addondata"
	"github.com/pjunak/ttrpg-codex/internal/application/campaigndata"
	"github.com/pjunak/ttrpg-codex/internal/application/campaignimport"
	applicationmedia "github.com/pjunak/ttrpg-codex/internal/application/media"
	sessionauth "github.com/pjunak/ttrpg-codex/internal/auth"
	"github.com/pjunak/ttrpg-codex/internal/backuparchive"
	"github.com/pjunak/ttrpg-codex/internal/backupbundle"
	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
	"github.com/pjunak/ttrpg-codex/internal/events"
	"github.com/pjunak/ttrpg-codex/internal/maintenance/processlock"
	"github.com/pjunak/ttrpg-codex/internal/storage/blobstore"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/addondatastore"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/campaignstore"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/credentialstore"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/mediastore"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/migrations"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/recoverystore"
	"github.com/pjunak/ttrpg-codex/internal/transport/httpapi"
	"github.com/pjunak/ttrpg-codex/internal/vaultfolder"
	"github.com/pjunak/ttrpg-codex/internal/version"
	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
)

const (
	addonAPIVersion       = "3.0.0"
	workerProtocolVersion = "1.0.0"
)

type hostRuntime struct {
	handler       http.Handler
	addons        *packagemanager.Manager
	languagePacks *githubsource.PackSync
	campaign      *campaigndata.Service
	stopping      func()
}

// close stops background language pack checks and the add-on runtimes.
func (runtime *hostRuntime) close(ctx context.Context) error {
	runtime.languagePacks.Stop()
	return runtime.addons.Shutdown(ctx)
}

// hostLocales are the languages the browser bundle ships
// (frontend/src/locales); the site enables them until the DM saves its
// languages.
var hostLocales = []string{"en", "cs"}

// enabledSiteLocales reads settings/language the way the browser does: a
// missing or unusable record means the host languages.
func enabledSiteLocales(ctx context.Context, records *campaignstore.Store) ([]string, error) {
	record, err := records.Get(ctx, campaign.Settings, "language")
	if errors.Is(err, campaignstore.ErrNotFound) {
		return hostLocales, nil
	}
	if err != nil {
		return nil, err
	}
	var value struct {
		EnabledLocales []string `json:"enabledLocales"`
	}
	if json.Unmarshal(record.Value, &value) != nil || len(value.EnabledLocales) > 32 {
		return hostLocales, nil
	}
	for _, locale := range value.EnabledLocales {
		if !packageinspect.LocalePattern.MatchString(locale) {
			return hostLocales, nil
		}
	}
	return value.EnabledLocales, nil
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	listenAddress := flag.String("listen", "127.0.0.1:3001", "HTTP listen address")
	dataDirectory := flag.String("data-dir", "data", "data directory")
	webDirectory := flag.String("web-dir", filepath.Join("frontend", "dist"), "built TypeScript frontend directory")
	secureCookies := flag.Bool("secure-cookies", false, "mark session cookies Secure (required behind production TLS)")
	timeZone := flag.String("time-zone", "UTC", "IANA time zone reported to add-on workers")
	resetPasswords := flag.Bool("reset-passwords", false, "offline: replace stored passwords from CODEX_DM_PASSWORD and optional CODEX_PLAYER_PASSWORD, then exit")
	flag.Parse()

	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	dataLock, err := processlock.AcquireHost(*dataDirectory)
	if err != nil {
		return fmt.Errorf("acquire data directory: %w", err)
	}
	defer dataLock.Close()
	if err := backuparchive.Recover(ctx, *dataDirectory, migrations.FS); err != nil {
		return fmt.Errorf("recover database restore: %w", err)
	}

	databasePath := filepath.Join(*dataDirectory, "codex.db")
	db, err := sqlite.Open(ctx, databasePath)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer db.Close()

	// Migrations are forward-only, so this copy is the way back to the host
	// that ran before. Without one the update does not go ahead.
	copied, err := sqlite.CopyBeforeMigration(ctx, db, migrations.FS, filepath.Join(*dataDirectory, "migration-copies"))
	if err != nil {
		return fmt.Errorf("copy database before migration: %w", err)
	}
	if copied != "" {
		logger.Info("database copied before migration", "path", copied)
	}
	result, err := sqlite.Migrate(ctx, db, migrations.FS)
	if err != nil {
		return fmt.Errorf("migrate database: %w", err)
	}
	logger.Info("database ready", "path", databasePath, "appliedMigrations", result.Applied)

	dmPassword := os.Getenv("CODEX_DM_PASSWORD")
	if *resetPasswords {
		if err := sessionauth.ResetCredentials(ctx, credentialstore.Store{DB: db}, dmPassword, os.Getenv("CODEX_PLAYER_PASSWORD")); err != nil {
			return fmt.Errorf("reset passwords: %w", err)
		}
		logger.Info("passwords reset and every session signed out; start the host normally")
		return nil
	}
	runtime, err := composeHost(
		ctx, db, *dataDirectory, dmPassword, os.Getenv("CODEX_PLAYER_PASSWORD"),
		*secureCookies, *timeZone, logger, os.DirFS(*webDirectory),
	)
	if err != nil {
		return err
	}
	defer func() {
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := runtime.close(shutdownCtx); err != nil {
			logger.Error("shut down add-on runtimes", "error", err)
		}
	}()
	server := &http.Server{
		Addr:              *listenAddress,
		Handler:           runtime.handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	server.RegisterOnShutdown(runtime.stopping)
	serveErrors := make(chan error, 1)
	go func() {
		logger.Info("host listening", "address", server.Addr, "version", version.Host)
		serveErrors <- server.ListenAndServe()
	}()

	select {
	case err := <-serveErrors:
		if !errors.Is(err, http.ErrServerClosed) {
			return fmt.Errorf("serve HTTP: %w", err)
		}
		return nil
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		_ = server.Close()
		return fmt.Errorf("shutdown HTTP server: %w", err)
	}
	return nil
}

func composeHost(
	ctx context.Context,
	db *sql.DB,
	dataDirectory string,
	dmPassword string,
	playerPassword string,
	secureCookies bool,
	timeZone string,
	logger *slog.Logger,
	frontend fs.FS,
) (*hostRuntime, error) {
	if logger == nil {
		logger = slog.Default()
	}
	authentication, err := sessionauth.New(sessionauth.Config{
		DMPassword: dmPassword, PlayerPassword: playerPassword,
		Context: ctx, CredentialStore: credentialstore.Store{DB: db},
		SessionStore: credentialstore.Store{DB: db},
	})
	if err != nil {
		return nil, fmt.Errorf("configure authentication: %w", err)
	}
	eventBroker, err := events.New(events.Config{DB: db})
	if err != nil {
		return nil, fmt.Errorf("configure event broker: %w", err)
	}
	recoveryPoints := &recoverystore.Store{DB: db, Events: eventBroker, Logger: logger}
	campaignRecords, err := campaignstore.New(campaignstore.Config{
		DB: db, Events: eventBroker, BeforeWrite: recoveryPoints.BeforeWrite,
	})
	if err != nil {
		return nil, fmt.Errorf("configure campaign record store: %w", err)
	}
	campaignData, err := campaigndata.New(campaignRecords)
	if err != nil {
		return nil, fmt.Errorf("configure campaign data service: %w", err)
	}
	campaignHistory, err := campaigndata.NewHistory(campaignData, campaignRecords)
	if err != nil {
		return nil, fmt.Errorf("configure campaign history: %w", err)
	}
	addonRecords, err := addondatastore.New(addondatastore.Config{DB: db, Events: eventBroker, BeforeWrite: recoveryPoints.BeforeWrite})
	if err != nil {
		return nil, fmt.Errorf("configure add-on data store: %w", err)
	}
	addonData, err := addondata.New(addonRecords, campaignRecords)
	if err != nil {
		return nil, fmt.Errorf("configure add-on data service: %w", err)
	}
	blobStorage, err := blobstore.New(
		db, filepath.Join(dataDirectory, "blobs"), blobstore.Options{BeforeWrite: recoveryPoints.BeforeWrite},
	)
	if err != nil {
		return nil, fmt.Errorf("configure blob storage: %w", err)
	}
	mediaAssets, err := mediastore.New(db)
	if err != nil {
		return nil, fmt.Errorf("configure media asset store: %w", err)
	}
	mediaService, err := applicationmedia.New(applicationmedia.Config{
		Blobs: blobStorage, Assets: mediaAssets, Records: campaignRecords,
		MapTileDirectory: filepath.Join(dataDirectory, "cache", "map-tiles-v1"),
	})
	if err != nil {
		return nil, fmt.Errorf("configure media service: %w", err)
	}
	backupBundles := backupbundle.Bundles{DB: db, Points: recoveryPoints, Blobs: blobStorage, HostVersion: version.Host}
	stopping := make(chan struct{})
	inspector, err := packageinspect.New(packageinspect.DefaultLimits)
	if err != nil {
		return nil, fmt.Errorf("configure package inspector: %w", err)
	}
	brokerStore, err := servicebroker.NewStore(db)
	if err != nil {
		return nil, fmt.Errorf("configure service store: %w", err)
	}
	requestContexts, err := requestcontext.New(requestcontext.Config{})
	if err != nil {
		return nil, fmt.Errorf("configure request contexts: %w", err)
	}
	serviceBroker, err := servicebroker.New(
		brokerStore, servicebroker.NewRuntimeDirectory(), requestContexts,
	)
	if err != nil {
		return nil, fmt.Errorf("configure service broker: %w", err)
	}
	runtimeFactory, err := packagemanager.NewSupervisorFactory(packagemanager.SupervisorFactoryConfig{
		Host: workersupervisor.HostInfo{
			// Workers stay English; browsers translate through message catalogs.
			Version: version.Host, Locale: "en", TimeZone: timeZone,
		},
		ProtocolVersion: workerProtocolVersion,
		HandlerFactory: packagemanager.WorkerHandlerFactoryFunc(func(
			spec packagemanager.RuntimeSpec,
		) (workerrpc.RequestHandler, error) {
			return workerhost.New(workerhost.Config{
				AddonID: spec.Identity.AddonID, Generation: spec.Identity.Generation,
				Manifest: spec.Manifest, Data: addonData,
				Services: serviceBroker, BoundServices: spec.BoundServices,
				ContextResolver: requestContexts,
				OnInternalError: func(invocation workerbroker.Invocation, cause error) {
					logger.Error("worker host method failed",
						"addonId", invocation.AddonID, "generationId", invocation.Generation,
						"method", invocation.Method, "error", cause,
					)
				},
			})
		}),
		Logger: logger,
	})
	if err != nil {
		return nil, fmt.Errorf("configure native worker runtime: %w", err)
	}
	addons, err := packagemanager.New(packagemanager.Config{
		DB: db, PackageDirectory: filepath.Join(dataDirectory, "addons"),
		Inspector: inspector, Broker: serviceBroker, DataLifecycle: addonData,
		RuntimeFactory: runtimeFactory,
		HostVersion:    version.Host, AddonAPIVersion: addonAPIVersion,
		WorkerProtocolVersion: workerProtocolVersion,
		AvailableCapabilities: []string{"data.transactions", "ui.contributions", "ui.controls.v1", "ui.i18n", "ui.markdown", "ui.markdown-editor", "ui.rule-details", "services.own", "worker.native"},
		EventPublisher:        eventBroker, Logger: logger,
		Monitoring: &packagemanager.MonitoringConfig{},
	})
	if err != nil {
		return nil, fmt.Errorf("configure package manager: %w", err)
	}
	recovery, err := addons.Recover(ctx)
	if err != nil {
		_ = addons.Shutdown(context.Background())
		return nil, fmt.Errorf("recover add-on generations: %w", err)
	}
	for _, result := range recovery {
		if result.Recovered {
			logger.Info("recovered add-on generation", "addonId", result.AddonID, "generationId", result.GenerationID)
		} else {
			logger.Warn(
				"add-on generation was not recovered",
				"addonId", result.AddonID, "generationId", result.GenerationID,
				"error", result.Error,
			)
		}
	}
	githubAddons, err := githubsource.New(githubsource.Config{DB: db, DataDirectory: dataDirectory, Lifecycle: addons, Inspector: inspector})
	if err != nil {
		_ = addons.Shutdown(context.Background())
		return nil, fmt.Errorf("configure GitHub add-ons: %w", err)
	}
	retentionEnabled := true
	if configured := os.Getenv("CODEX_ADDON_AUTO_CLEANUP"); configured != "" {
		if configured != "true" && configured != "false" {
			_ = addons.Shutdown(context.Background())
			return nil, fmt.Errorf("CODEX_ADDON_AUTO_CLEANUP must be true or false")
		}
		retentionEnabled = configured == "true"
	}
	if err := addons.ConfigurePackageRetention(ctx, retentionEnabled); err != nil {
		logger.Warn("automatic package cleanup will retry", "error", err)
	}

	campaignImports, err := campaignimport.New(ctx, db, campaignRecords, addonRecords, addonData, addons)
	if err != nil {
		_ = addons.Shutdown(context.Background())
		return nil, fmt.Errorf("configure campaign imports: %w", err)
	}
	var vault httpapi.Vault
	if directory := os.Getenv("CODEX_VAULT_DIR"); directory != "" {
		vault = vaultfolder.Folder{Directory: directory}
	}
	handler, err := httpapi.New(httpapi.Config{
		AddonGitHub: githubAddons,
		Version:     version.Host, DB: db, Logger: logger,
		Authentication: authentication, SecureCookies: secureCookies,
		CampaignData:             campaignData,
		CampaignMutations:        campaignData,
		CampaignWriter:           httpapi.SessionCampaignMutationAuthorizer(authentication),
		CampaignHistory:          campaignHistory,
		CampaignEnums:            campaignData,
		CampaignEnumWriter:       httpapi.SessionCampaignDMAuthorizer(authentication),
		CampaignBundles:          campaignImports,
		BackupBundles:            backupBundles,
		RecoveryPoints:           recoveryPoints,
		BackupAuthorizer:         httpapi.SessionAdminAuthorizer(authentication),
		Media:                    mediaService,
		MediaAuthorizer:          httpapi.SessionMediaAuthorizer(authentication),
		Vault:                    vault,
		VaultAuthorizer:          httpapi.SessionAdminAuthorizer(authentication),
		AddonData:                addonData,
		AddonDataAuthorizer:      httpapi.SessionAddonDataAuthorizer(authentication),
		AddonContent:             addons,
		ContentAuthorizer:        httpapi.SessionBrowserAuthorizer,
		BrowserServices:          httpapi.WithCampaignImports(addons, campaignImports),
		BrowserServiceAuthorizer: httpapi.SessionBrowserServiceAuthorizer(authentication),
		ClientServices:           addons,
		AddonLifecycle:           addons, AdminAuthorizer: httpapi.SessionAdminAuthorizer(authentication),
		BrowserAddons: addons, BrowserAuthorizer: httpapi.SessionBrowserAuthorizer,
		Events: eventBroker, EventAuthorizer: httpapi.SessionEventAuthorizer, ShuttingDown: stopping,
		Frontend: frontend,
	})
	if err != nil {
		_ = addons.Shutdown(context.Background())
		return nil, fmt.Errorf("configure HTTP API: %w", err)
	}
	languagePacks, err := githubsource.NewPackSync(githubsource.PackSyncConfig{
		Service: githubAddons, Host: addons, Logger: logger,
		EnabledLocales: func(ctx context.Context) ([]string, error) { return enabledSiteLocales(ctx, campaignRecords) },
		Subscribe:      func() (*events.Subscription, error) { return eventBroker.Subscribe(events.AudienceDM) },
	})
	if err != nil {
		_ = addons.Shutdown(context.Background())
		return nil, fmt.Errorf("configure language packs: %w", err)
	}
	addons.StartMonitoring(ctx)
	languagePacks.Start(ctx)
	return &hostRuntime{
		handler: handler, addons: addons, campaign: campaignData, languagePacks: languagePacks,
		stopping: sync.OnceFunc(func() { close(stopping) }),
	}, nil
}
