package packagemanager

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"

	semver "github.com/Masterminds/semver/v3"
	"github.com/pjunak/ttrpg-codex/internal/addons/packageinspect"
	"github.com/pjunak/ttrpg-codex/internal/addons/servicebroker"
	"github.com/pjunak/ttrpg-codex/internal/addons/workersupervisor"
)

func (manager *Manager) activateLocked(
	ctx context.Context,
	plan ActivationPlan,
	eventKind string,
	reviewID string,
) (ActivationResult, error) {
	if err := manager.requireSettledUpdate(ctx); err != nil {
		return ActivationResult{}, err
	}
	state, generation, report, permissions, services, normalizedIDs, err := manager.prepareActivation(ctx, plan, true)
	if err != nil {
		return ActivationResult{}, err
	}
	plan.GrantedPermissionIDs = normalizedIDs
	previousID := state.ActiveGenerationID
	previous, hasPrevious := manager.runtimes[plan.AddonID]
	// Without a runtime the previous generation failed to recover; replacing it
	// is the repair. A different live generation means recovery is incomplete.
	if hasPrevious && previous.generation.GenerationID != previousID {
		return ActivationResult{}, ErrRecoveryRequired
	}
	if previousID == plan.GenerationID && reflect.DeepEqual(state.GrantedPermissionIDs, plan.GrantedPermissionIDs) {
		return ActivationResult{State: state, Generation: generation, PreviousGenerationID: previousID}, nil
	}
	if dependents := manager.activationDependents(report.Manifest); len(dependents) != 0 {
		return ActivationResult{}, fmt.Errorf("%w: %s", ErrActivationCohort, strings.Join(dependents, ", "))
	}

	ctx, cancel := detachTransition(ctx)
	defer cancel()
	nextRuntime, err := manager.createRuntime(report, generation, permissions, services)
	if err != nil {
		_ = manager.store.recordFailure(ctx, plan.AddonID, plan.GenerationID, "activation-failed", err)
		return ActivationResult{}, fmt.Errorf("%w: %v", ErrActivationFailed, err)
	}
	if nextRuntime != nil {
		if err := nextRuntime.Start(ctx); err != nil {
			_ = manager.store.recordFailure(ctx, plan.AddonID, plan.GenerationID, "activation-failed", err)
			return ActivationResult{}, fmt.Errorf("%w: start runtime: %v", ErrActivationFailed, err)
		}
	}
	stopNext := true
	defer func() {
		if stopNext && nextRuntime != nil {
			_ = nextRuntime.Shutdown(context.Background())
		}
	}()
	dataTransition, err := manager.dataLifecycle.BeginActivation(
		ctx, plan.AddonID, plan.GenerationID, report.DataRegistry(),
	)
	if err != nil {
		_ = manager.store.recordFailure(ctx, plan.AddonID, plan.GenerationID, "activation-failed", err)
		return ActivationResult{}, fmt.Errorf("%w: prepare data generation: %v", ErrActivationFailed, err)
	}
	defer dataTransition.Rollback()
	catalogChanged, err := manager.publishServices(ctx, report, generation, nextRuntime, previousID)
	if err != nil {
		var rollbackErr error
		if catalogChanged {
			rollbackErr = manager.restoreServices(ctx, plan.AddonID, previous, hasPrevious, plan.GenerationID)
		}
		failure := errors.Join(err, rollbackErr)
		_ = manager.store.recordFailure(ctx, plan.AddonID, plan.GenerationID, "activation-failed", failure)
		return ActivationResult{}, fmt.Errorf("%w: publish services: %v", ErrActivationFailed, failure)
	}
	newState, err := manager.store.setActive(
		ctx, plan.AddonID, plan.GenerationID, plan.ExpectedStateRevision,
		plan.GrantedPermissionIDs, eventKind, reviewID,
	)
	if err != nil {
		rollbackErr := manager.restoreServices(ctx, plan.AddonID, previous, hasPrevious, plan.GenerationID)
		failure := errors.Join(err, rollbackErr)
		_ = manager.store.recordFailure(ctx, plan.AddonID, plan.GenerationID, "activation-failed", failure)
		return ActivationResult{}, failure
	}
	dataTransition.Commit()
	manager.runtimes[plan.AddonID] = activeRuntime{
		generation: generation, report: report, content: report.ContentRegistry(), runtime: nextRuntime,
		services: append([]servicebroker.Handle(nil), services...),
	}
	stopNext = false
	manager.workerReadyLocked(newState)
	manager.publishBrowserGraphChangeLocked(ctx, plan.AddonID, eventKind)

	result := ActivationResult{
		ReviewID: reviewID, State: newState, Generation: generation, PreviousGenerationID: previousID,
	}
	if hasPrevious && previous.runtime != nil {
		if err := previous.runtime.Shutdown(ctx); err != nil {
			result.CleanupError = err.Error()
			_ = manager.store.recordFailure(ctx, previous.generation.AddonID, previous.generation.GenerationID, "cleanup-failed", err)
		}
	}
	manager.cleanupAfterActivationLocked(ctx, &result)
	return result, nil
}

func (manager *Manager) prepareActivation(
	ctx context.Context,
	plan ActivationPlan,
	requireRecoveredDependencies bool,
) (State, Generation, packageinspect.Report, []packageinspect.Permission, []servicebroker.Handle, []string, error) {
	state, err := manager.store.state(ctx, plan.AddonID)
	if err != nil {
		return State{}, Generation{}, packageinspect.Report{}, nil, nil, nil, err
	}
	if state.Revision != plan.ExpectedStateRevision || plan.GenerationID == "" {
		return State{}, Generation{}, packageinspect.Report{}, nil, nil, nil, ErrStaleActivationPlan
	}
	generation, err := manager.store.generation(ctx, plan.AddonID, plan.GenerationID)
	if err != nil {
		return State{}, Generation{}, packageinspect.Report{}, nil, nil, nil, err
	}
	report, err := manager.loadPackage(ctx, plan.AddonID, plan.GenerationID)
	if err != nil {
		return State{}, Generation{}, packageinspect.Report{}, nil, nil, nil, err
	}
	if err := manager.validateCompatibility(report.Manifest); err != nil {
		return State{}, Generation{}, packageinspect.Report{}, nil, nil, nil, err
	}
	if err := manager.validateRulesCompatibility(ctx, report.Manifest); err != nil {
		return State{}, Generation{}, packageinspect.Report{}, nil, nil, nil, err
	}
	if err := manager.validateRuleSources(ctx, report); err != nil {
		return State{}, Generation{}, packageinspect.Report{}, nil, nil, nil, err
	}
	if err := manager.validateDependencies(ctx, report.Manifest, requireRecoveredDependencies); err != nil {
		return State{}, Generation{}, packageinspect.Report{}, nil, nil, nil, err
	}
	permissions, normalizedIDs, err := approvedPermissions(report.Manifest.Permissions, plan.GrantedPermissionIDs)
	if err != nil {
		return State{}, Generation{}, packageinspect.Report{}, nil, nil, nil, err
	}
	services, err := manager.resolveServices(ctx, report.Manifest)
	if err != nil {
		return State{}, Generation{}, packageinspect.Report{}, nil, nil, nil, err
	}
	return state, generation, report, permissions, services, normalizedIDs, nil
}

func (manager *Manager) validateCompatibility(manifest packageinspect.Manifest) error {
	checks := []struct {
		name       string
		version    *semver.Version
		constraint string
	}{
		{"host", manager.hostVersion, manifest.Compatibility.Host},
		{"Add-on API", manager.addonAPIVersion, manifest.Compatibility.AddonAPI},
	}
	if manifest.Runtime != nil && manifest.Runtime.Worker != nil {
		checks = append(checks,
			struct {
				name       string
				version    *semver.Version
				constraint string
			}{"worker protocol compatibility", manager.workerProtocolVersion, manifest.Compatibility.WorkerProtocol},
			struct {
				name       string
				version    *semver.Version
				constraint string
			}{"worker protocol", manager.workerProtocolVersion, manifest.Runtime.Worker.Protocol},
		)
	}
	for _, check := range checks {
		constraint, err := semver.NewConstraint(check.constraint)
		if err != nil || !constraint.Check(check.version) {
			return fmt.Errorf("%w: %s %s does not satisfy %q", ErrCompatibility, check.name, check.version, check.constraint)
		}
	}
	for _, capability := range manifest.Capabilities.Required {
		if _, exists := manager.capabilities[capability]; !exists {
			return fmt.Errorf("%w: %s", ErrCapability, capability)
		}
	}
	return nil
}

func (manager *Manager) validateDependencies(
	ctx context.Context,
	manifest packageinspect.Manifest,
	requireRecovered bool,
) error {
	for _, dependency := range manifest.Dependencies {
		version, exists, err := manager.store.activeVersion(ctx, dependency.ID)
		if err != nil {
			return err
		}
		if !exists {
			if dependency.Required {
				return fmt.Errorf("%w: %s is not active", ErrDependency, dependency.ID)
			}
			continue
		}
		constraint, err := semver.NewConstraint(dependency.Range)
		parsed, parseErr := semver.StrictNewVersion(version)
		if err != nil || parseErr != nil || !constraint.Check(parsed) {
			if dependency.Required {
				return fmt.Errorf("%w: %s %s does not satisfy %q", ErrDependency, dependency.ID, version, dependency.Range)
			}
			continue
		}
		if requireRecovered && dependency.Required {
			if _, recovered := manager.runtimes[dependency.ID]; !recovered {
				return fmt.Errorf("%w: %s is not recovered", ErrDependency, dependency.ID)
			}
		}
	}
	return nil
}

func (manager *Manager) createRuntime(
	report packageinspect.Report,
	generation Generation,
	permissions []packageinspect.Permission,
	services []servicebroker.Handle,
) (Runtime, error) {
	if report.Manifest.Runtime == nil || report.Manifest.Runtime.Worker == nil {
		return nil, nil
	}
	if manager.runtimeFactory == nil {
		return nil, ErrRuntimeUnsupported
	}
	runtime, err := manager.runtimeFactory.New(RuntimeSpec{
		Identity: workersupervisor.Identity{
			AddonID: report.Manifest.ID, Version: report.Manifest.Version, Generation: generation.GenerationID,
		},
		RootDirectory:      filepath.Join(manager.generationDirectory(generation.AddonID, generation.GenerationID), "root"),
		Manifest:           report.Manifest,
		GrantedPermissions: append([]packageinspect.Permission(nil), permissions...),
		BoundServices:      append([]servicebroker.Handle(nil), services...),
	})
	if err != nil {
		return nil, err
	}
	if runtime == nil {
		return nil, fmt.Errorf("%w: runtime factory returned nil", ErrRuntimeUnsupported)
	}
	return runtime, nil
}
