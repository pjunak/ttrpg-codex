package packagemanager

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	semver "github.com/Masterminds/semver/v3"
	"github.com/pjunak/ttrpg-codex/internal/addons/contentcontract"
	"github.com/pjunak/ttrpg-codex/internal/addons/datalifecycle"
	"github.com/pjunak/ttrpg-codex/internal/addons/packageinspect"
	"github.com/pjunak/ttrpg-codex/internal/addons/servicebroker"
	"github.com/pjunak/ttrpg-codex/internal/addons/workersupervisor"
	"github.com/pjunak/ttrpg-codex/internal/events"
)

const defaultMaxArchiveBytes int64 = 128 << 20

// transitionTimeout bounds a confirmed lifecycle transition once it no longer
// follows the browser request that started it.
const transitionTimeout = 2 * time.Minute

// detachTransition lets a confirmed transition finish after its browser
// request ends. A worker stopped under a cancelled context is left running
// and untracked, because Supervisor.Shutdown returns at once.
func detachTransition(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(ctx), transitionTimeout)
}

type Config struct {
	DB                    *sql.DB
	PackageDirectory      string
	Inspector             *packageinspect.Inspector
	Broker                *servicebroker.Broker
	DataLifecycle         datalifecycle.Coordinator
	RuntimeFactory        RuntimeFactory
	HostVersion           string
	AddonAPIVersion       string
	WorkerProtocolVersion string
	AvailableCapabilities []string
	MaxArchiveBytes       int64
	Now                   func() time.Time
	GenerateID            func() (string, error)
	Logger                *slog.Logger
	EventPublisher        EventPublisher
	Monitoring            *MonitoringConfig
}

type EventPublisher interface {
	Publish(context.Context, events.Publication) (events.Event, error)
}

type activeRuntime struct {
	generation Generation
	report     packageinspect.Report
	content    *contentcontract.Registry
	runtime    Runtime
	services   []servicebroker.Handle
}

type Manager struct {
	automaticCleanup      bool
	store                 *store
	directory             string
	stagingDirectory      string
	inspector             *packageinspect.Inspector
	broker                *servicebroker.Broker
	dataLifecycle         datalifecycle.Coordinator
	runtimeFactory        RuntimeFactory
	hostVersion           *semver.Version
	addonAPIVersion       *semver.Version
	workerProtocolVersion *semver.Version
	capabilities          map[string]struct{}
	maxArchiveBytes       int64
	generateID            func() (string, error)
	logger                *slog.Logger
	eventPublisher        EventPublisher

	monitorMu       sync.Mutex
	monitorCancel   context.CancelFunc
	monitorDone     chan struct{}
	monitoring      *workerMonitor
	mu              sync.Mutex
	runtimes        map[string]activeRuntime
	contentRevision int64
	contentCache    map[string]*contentcontract.Registry
	// manifestTexts caches translated manifest texts by generation ID;
	// generations are immutable.
	manifestTexts map[string]map[string]map[string]string
	// languagePacks holds the stored language packs by add-on and language,
	// packChecks the latest check of each add-on and packCatalogs the merged
	// catalogs by generation and pack.
	languagePacks map[string]map[string]storedLanguagePack
	packChecks    map[string]LanguagePackCheck
	packCatalogs  map[string]mergedPackCatalog
}

func New(config Config) (*Manager, error) {
	if config.Inspector == nil || config.Broker == nil || config.DataLifecycle == nil {
		return nil, fmt.Errorf("%w: inspector, service broker, and data lifecycle are required", ErrInvalidConfig)
	}
	if config.PackageDirectory == "" {
		return nil, fmt.Errorf("%w: package directory is required", ErrInvalidConfig)
	}
	directory, err := filepath.Abs(config.PackageDirectory)
	if err != nil {
		return nil, fmt.Errorf("%w: resolve package directory: %v", ErrInvalidConfig, err)
	}
	if filepath.Dir(directory) == directory {
		return nil, fmt.Errorf("%w: filesystem root cannot be the package directory", ErrInvalidConfig)
	}
	if err := os.MkdirAll(directory, 0o750); err != nil {
		return nil, fmt.Errorf("create package directory: %w", err)
	}
	stagingDirectory := filepath.Join(directory, ".staging")
	if err := os.MkdirAll(stagingDirectory, 0o750); err != nil {
		return nil, fmt.Errorf("create package staging directory: %w", err)
	}
	if config.Now == nil {
		config.Now = time.Now
	}
	store, err := newStore(config.DB, config.Now)
	if err != nil {
		return nil, err
	}
	hostVersion, err := semver.StrictNewVersion(config.HostVersion)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid host version %q", ErrInvalidConfig, config.HostVersion)
	}
	addonAPIVersion, err := semver.StrictNewVersion(config.AddonAPIVersion)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid Add-on API version %q", ErrInvalidConfig, config.AddonAPIVersion)
	}
	workerProtocolVersion, err := semver.StrictNewVersion(config.WorkerProtocolVersion)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid worker protocol version %q", ErrInvalidConfig, config.WorkerProtocolVersion)
	}
	capabilities := make(map[string]struct{}, len(config.AvailableCapabilities))
	for _, capability := range config.AvailableCapabilities {
		if capability == "" {
			return nil, fmt.Errorf("%w: empty available capability", ErrInvalidConfig)
		}
		capabilities[capability] = struct{}{}
	}
	if config.MaxArchiveBytes <= 0 {
		config.MaxArchiveBytes = defaultMaxArchiveBytes
	}
	if config.GenerateID == nil {
		config.GenerateID = randomID
	}
	if config.Logger == nil {
		config.Logger = slog.Default()
	}
	monitoring, err := newWorkerMonitor(config.Monitoring)
	if err != nil {
		return nil, fmt.Errorf("configure worker monitoring: %w", err)
	}
	return &Manager{
		monitoring:            monitoring,
		store:                 store,
		directory:             directory,
		stagingDirectory:      stagingDirectory,
		inspector:             config.Inspector,
		broker:                config.Broker,
		dataLifecycle:         config.DataLifecycle,
		runtimeFactory:        config.RuntimeFactory,
		hostVersion:           hostVersion,
		addonAPIVersion:       addonAPIVersion,
		workerProtocolVersion: workerProtocolVersion,
		capabilities:          capabilities,
		maxArchiveBytes:       config.MaxArchiveBytes,
		generateID:            config.GenerateID,
		logger:                config.Logger,
		eventPublisher:        config.EventPublisher,
		runtimes:              make(map[string]activeRuntime),
		manifestTexts:         make(map[string]map[string]map[string]string),
		languagePacks:         map[string]map[string]storedLanguagePack{},
		packChecks:            map[string]LanguagePackCheck{},
		packCatalogs:          map[string]mergedPackCatalog{},
	}, nil
}

func (manager *Manager) Snapshot(ctx context.Context, addonID string, eventLimit int) (Snapshot, error) {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	snapshot, err := manager.store.snapshot(ctx, addonID, eventLimit)
	if err != nil {
		return Snapshot{}, err
	}
	for index := range snapshot.Generations {
		generation := &snapshot.Generations[index]
		generation.ManifestTexts = manager.generationManifestTextsLocked(ctx, addonID, generation.GenerationID)
	}
	if active, exists := manager.runtimes[addonID]; exists && active.runtime != nil {
		runtimeSnapshot := active.runtime.Snapshot()
		snapshot.Runtime = &runtimeSnapshot
	} else if watch := manager.watchForStateLocked(snapshot.State); watch != nil && watch.blocked {
		identity := workersupervisor.Identity{AddonID: addonID, Generation: watch.generation}
		for _, generation := range snapshot.Generations {
			if generation.GenerationID == watch.generation {
				identity.Version = generation.Version
				break
			}
		}
		value := workersupervisor.Snapshot{Identity: identity}
		if watch.snapshot != nil {
			value = workersupervisor.AdministrativeSnapshot(*watch.snapshot)
		}
		value.State = workersupervisor.StateFailed
		value.LastError = watch.message
		snapshot.Runtime = &value
	}
	return snapshot, nil
}

// generationManifestTextsLocked returns one generation's translated manifest
// texts, from the running report or else from the stored archive. A failed
// read leaves the generation in English and is logged, not cached.
func (manager *Manager) generationManifestTextsLocked(ctx context.Context, addonID, generationID string) map[string]map[string]string {
	if texts, cached := manager.manifestTexts[generationID]; cached {
		return texts
	}
	var texts map[string]map[string]string
	if active, running := manager.runtimes[addonID]; running && active.generation.GenerationID == generationID {
		texts = packageinspect.ManifestTranslations(active.report.Locales)
	} else {
		archive := filepath.Join(manager.generationDirectory(addonID, generationID), "package.zip")
		read, err := manager.inspector.ManifestTranslationsFile(ctx, archive)
		if err != nil {
			if ctx.Err() == nil {
				manager.logger.Warn("read add-on manifest translations", "addon", addonID, "generation", generationID, "error", err)
			}
			return nil
		}
		texts = read
	}
	manager.manifestTexts[generationID] = texts
	return texts
}

// InstalledAddonIDs includes disabled and staged-only packages, unlike the active browser graph.
func (manager *Manager) InstalledAddonIDs(ctx context.Context) ([]string, error) {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	return manager.store.installedAddonIDs(ctx)
}

func versionSatisfies(version, constraint string) bool {
	parsedVersion, versionErr := semver.StrictNewVersion(version)
	parsedConstraint, constraintErr := semver.NewConstraint(constraint)
	return versionErr == nil && constraintErr == nil && parsedConstraint.Check(parsedVersion)
}

func optionalServiceError(err error) bool {
	return errors.Is(err, servicebroker.ErrServiceUnavailable) ||
		errors.Is(err, servicebroker.ErrAmbiguousProvider) ||
		errors.Is(err, servicebroker.ErrInvalidSelection) ||
		errors.Is(err, servicebroker.ErrStaleBinding) ||
		errors.Is(err, servicebroker.ErrRuntimeUnavailable)
}

func approvedPermissions(
	requested []packageinspect.Permission,
	grantedIDs []string,
) ([]packageinspect.Permission, []string, error) {
	granted := append([]string(nil), grantedIDs...)
	sort.Strings(granted)
	for index, value := range granted {
		if value == "" || index > 0 && granted[index-1] == value {
			return nil, nil, fmt.Errorf("%w: duplicate or empty grant %q", ErrPermission, value)
		}
	}
	requestedByID := make(map[string]packageinspect.Permission, len(requested))
	for _, permission := range requested {
		requestedByID[permission.ID] = permission
	}
	result := make([]packageinspect.Permission, 0, len(granted))
	for _, id := range granted {
		permission, exists := requestedByID[id]
		if !exists {
			return nil, nil, fmt.Errorf("%w: unrequested permission %s", ErrPermission, id)
		}
		result = append(result, permission)
	}
	for _, permission := range requested {
		if permission.Optional {
			continue
		}
		index := sort.SearchStrings(granted, permission.ID)
		if index == len(granted) || granted[index] != permission.ID {
			return nil, nil, fmt.Errorf("%w: required permission %s was not granted", ErrPermission, permission.ID)
		}
	}
	return result, granted, nil
}

func providerDeclarations(report packageinspect.Report) []servicebroker.ProviderDeclaration {
	result := make([]servicebroker.ProviderDeclaration, 0, len(report.Manifest.Services.Provides))
	for _, provider := range report.Manifest.Services.Provides {
		result = append(result, servicebroker.ProviderDeclaration{
			Contract: provider.Contract, Version: provider.Version,
			Transport: servicebroker.Transport(provider.Transport), Schema: provider.Schema,
			Exclusive: provider.Exclusive,
		})
	}
	return result
}

// activeReport returns an active generation's inspected report. A running
// generation reuses the report it was activated with instead of re-reading,
// re-hashing and re-verifying its archive under the manager lock.
func (manager *Manager) activeReport(ctx context.Context, addonID, generationID string) (packageinspect.Report, error) {
	if live, ok := manager.runtimes[addonID]; ok && live.generation.GenerationID == generationID {
		return live.report, nil
	}
	return manager.loadPackage(ctx, addonID, generationID)
}

func randomID() (string, error) {
	var value [16]byte
	if _, err := rand.Read(value[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(value[:]), nil
}
