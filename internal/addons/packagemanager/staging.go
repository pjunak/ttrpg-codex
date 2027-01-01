package packagemanager

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	addonv3 "github.com/pjunak/ttrpg-codex/contracts/addons/v3"
	"github.com/pjunak/ttrpg-codex/internal/addons/packageinspect"

	"github.com/pjunak/ttrpg-codex/internal/ctxio"
)

// Stage copies, validates, and extracts one package into a content-addressed
// immutable generation directory. It records no grants and changes no active
// runtime or provider catalog.
func (manager *Manager) Stage(ctx context.Context, archivePath string) (Generation, error) {
	input, err := os.Open(archivePath)
	if err != nil {
		return Generation{}, fmt.Errorf("open package source: %w", err)
	}
	defer input.Close()
	info, err := input.Stat()
	if err != nil {
		return Generation{}, fmt.Errorf("stat package source: %w", err)
	}
	if !info.Mode().IsRegular() {
		return Generation{}, fmt.Errorf("package source is not a regular file")
	}
	if info.Size() > manager.maxArchiveBytes {
		return Generation{}, fmt.Errorf("package source exceeds %d bytes", manager.maxArchiveBytes)
	}
	return manager.stageArchive(ctx, input, nil)
}

// StageArchive validates and publishes an uploaded package without exposing a
// caller-controlled filesystem path to the lifecycle boundary.
func (manager *Manager) StageArchive(ctx context.Context, archive io.Reader) (Generation, error) {
	if archive == nil {
		return Generation{}, fmt.Errorf("%w: package archive is required", ErrInvalidPackage)
	}
	return manager.stageArchive(ctx, archive, nil)
}

// StageUpdateArchive binds a slow remote download to the installation that
// requested it. Completion after uninstall or another transition cannot reinstall.
func (manager *Manager) StageUpdateArchive(ctx context.Context, archive io.Reader, addonID string, expectedRevision int64) (Generation, error) {
	if archive == nil || !addonv3.ValidAddonID(addonID) || expectedRevision < 0 {
		return Generation{}, ErrInvalidPackage
	}
	return manager.stageArchive(ctx, archive, &State{AddonID: addonID, Revision: expectedRevision})
}

// stageArchive receives and extracts the package before taking the lock: an
// upload lasts as long as its connection needs, and add-on pages wait on that
// lock. The stage directory is this call's own until it is published.
func (manager *Manager) stageArchive(ctx context.Context, archive io.Reader, expected *State) (Generation, error) {
	stageID, err := manager.generateID()
	if err != nil {
		return Generation{}, fmt.Errorf("generate staging ID: %w", err)
	}
	if !validStageID(stageID) {
		return Generation{}, fmt.Errorf("%w: generated staging ID is invalid", ErrInvalidConfig)
	}
	stageDirectory := filepath.Join(manager.stagingDirectory, stageID)
	if err := os.Mkdir(stageDirectory, 0o750); err != nil {
		return Generation{}, fmt.Errorf("create package stage: %w", err)
	}
	stagePublished := false
	defer func() {
		if !stagePublished {
			_ = manager.removeStage(stageDirectory)
		}
	}()
	stagedArchive := filepath.Join(stageDirectory, "package.zip")
	if err := copyBoundedArchive(ctx, archive, stagedArchive, manager.maxArchiveBytes); err != nil {
		return Generation{}, err
	}
	report, err := manager.inspector.InspectAndExtractFile(ctx, stagedArchive, filepath.Join(stageDirectory, "root"))
	if err != nil {
		return Generation{}, fmt.Errorf("%w: %v", ErrInvalidPackage, err)
	}
	if !addonv3.ValidAddonID(report.Manifest.ID) {
		return Generation{}, fmt.Errorf("%w: add-on id is not a safe package path", ErrInvalidPackage)
	}
	if expected != nil && report.Manifest.ID != expected.AddonID {
		return Generation{}, ErrInvalidPackage
	}

	manager.mu.Lock()
	defer manager.mu.Unlock()
	if expected != nil {
		snapshot, err := manager.store.snapshot(ctx, expected.AddonID, 1)
		if err != nil {
			return Generation{}, err
		}
		if snapshot.State.Revision != expected.Revision {
			return Generation{}, ErrStaleActivationPlan
		}
	}
	generationID := report.ArchiveSHA256
	var pending bool
	if err := manager.store.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM addon_package_cleanups c, json_each(c.review_json, '$.generations') g WHERE c.status='pending' AND g.value ->> 'remove' = 1 AND g.value ->> 'addonId' = ? AND g.value ->> 'generationId' = ?)`, report.Manifest.ID, generationID).Scan(&pending); err != nil {
		return Generation{}, err
	}
	if pending {
		return Generation{}, ErrCleanupPending
	}
	finalDirectory := manager.generationDirectory(report.Manifest.ID, generationID)
	if err := os.MkdirAll(filepath.Dir(finalDirectory), 0o750); err != nil {
		return Generation{}, fmt.Errorf("create generation parent: %w", err)
	}
	if _, err := os.Lstat(finalDirectory); err == nil {
		existing, loadErr := manager.loadPackage(ctx, report.Manifest.ID, generationID)
		if loadErr != nil {
			removed, err := manager.store.uninstallHash(ctx, report.Manifest.ID)
			if err != nil {
				return Generation{}, err
			}
			if removed == "" {
				return Generation{}, fmt.Errorf("%w: existing content-addressed generation is invalid: %v", ErrInvalidPackage, loadErr)
			}
			// A validated reinstall can repair a retired corrupt generation. Keep
			// the original directory for inspection rather than deleting its bytes.
			retiredDirectory := filepath.Join(manager.directory, report.Manifest.ID, "retired", generationID+"-"+stageID)
			if err := os.MkdirAll(filepath.Dir(retiredDirectory), 0o750); err != nil {
				return Generation{}, err
			}
			if err := os.Rename(finalDirectory, retiredDirectory); err != nil {
				return Generation{}, err
			}
			if err := os.Rename(stageDirectory, finalDirectory); err != nil {
				return Generation{}, errors.Join(err, os.Rename(retiredDirectory, finalDirectory))
			}
			stagePublished = true
		} else {
			if existing.Manifest.Version != report.Manifest.Version {
				return Generation{}, fmt.Errorf("%w: existing content-addressed generation has the wrong version", ErrInvalidPackage)
			}
			if err := manager.removeStage(stageDirectory); err != nil {
				return Generation{}, err
			}
			stagePublished = true
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return Generation{}, fmt.Errorf("inspect generation destination: %w", err)
	} else {
		if err := os.Rename(stageDirectory, finalDirectory); err != nil {
			return Generation{}, fmt.Errorf("publish package generation: %w", err)
		}
		stagePublished = true
	}
	return manager.store.recordGeneration(ctx, packageRecord{
		Manifest: report.Manifest, GenerationID: generationID, ArchiveSHA256: report.ArchiveSHA256,
	})
}

func (manager *Manager) loadPackage(ctx context.Context, addonID, generationID string) (packageinspect.Report, error) {
	if !addonv3.ValidAddonID(addonID) || !addonv3.ValidSHA256(generationID) {
		return packageinspect.Report{}, ErrGenerationNotFound
	}
	archive := filepath.Join(manager.generationDirectory(addonID, generationID), "package.zip")
	report, err := manager.inspector.InspectFile(ctx, archive)
	if err != nil {
		return packageinspect.Report{}, fmt.Errorf("%w: %v", ErrInvalidPackage, err)
	}
	if report.Manifest.ID != addonID || report.ArchiveSHA256 != generationID {
		return packageinspect.Report{}, fmt.Errorf("%w: generation identity does not match archive", ErrInvalidPackage)
	}
	root := filepath.Join(manager.generationDirectory(addonID, generationID), "root")
	if info, err := os.Stat(root); err != nil || !info.IsDir() {
		return packageinspect.Report{}, fmt.Errorf("%w: extracted package root is unavailable", ErrInvalidPackage)
	}
	if err := manager.inspector.VerifyExtracted(ctx, root, report); err != nil {
		return packageinspect.Report{}, fmt.Errorf("%w: extracted generation verification failed: %v", ErrInvalidPackage, err)
	}
	return report, nil
}

func (manager *Manager) generationDirectory(addonID, generationID string) string {
	return filepath.Join(manager.directory, addonID, "generations", generationID)
}

func (manager *Manager) removeStage(stageDirectory string) error {
	relative, err := filepath.Rel(manager.stagingDirectory, stageDirectory)
	if err != nil || relative == "." || relative == ".." || filepath.IsAbs(relative) || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return fmt.Errorf("refuse to remove package stage outside staging directory")
	}
	if err := os.RemoveAll(stageDirectory); err != nil {
		return fmt.Errorf("remove package stage: %w", err)
	}
	return nil
}

func copyBoundedArchive(ctx context.Context, input io.Reader, destination string, maximum int64) error {
	output, err := os.OpenFile(destination, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o640)
	if err != nil {
		return fmt.Errorf("create staged package: %w", err)
	}
	reader := ctxio.Reader(ctx, io.LimitReader(input, maximum+1))
	written, copyErr := io.Copy(output, reader)
	if copyErr == nil && written > maximum {
		copyErr = fmt.Errorf("package source exceeds %d bytes", maximum)
	}
	if copyErr == nil {
		copyErr = output.Sync()
	}
	closeErr := output.Close()
	if copyErr != nil {
		return fmt.Errorf("copy staged package: %w", copyErr)
	}
	if closeErr != nil {
		return fmt.Errorf("close staged package: %w", closeErr)
	}
	return nil
}

func validStageID(value string) bool {
	if len(value) < 16 || len(value) > 100 {
		return false
	}
	for _, character := range value {
		if character < 'a' || character > 'z' {
			if character < '0' || character > '9' {
				return false
			}
		}
	}
	return true
}
