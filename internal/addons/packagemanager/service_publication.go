package packagemanager

import (
	"context"
	"fmt"
	"sort"

	"github.com/pjunak/ttrpg-codex/internal/addons/contenttransport"
	"github.com/pjunak/ttrpg-codex/internal/addons/packageinspect"
	"github.com/pjunak/ttrpg-codex/internal/addons/servicebroker"
)

func (manager *Manager) resolveServices(ctx context.Context, manifest packageinspect.Manifest) ([]servicebroker.Handle, error) {
	consumers := append([]packageinspect.ConsumedService(nil), manifest.Services.Consumes...)
	sort.Slice(consumers, func(left, right int) bool { return consumers[left].Contract < consumers[right].Contract })
	result := make([]servicebroker.Handle, 0)
	for _, consumer := range consumers {
		requirement := servicebroker.Requirement{
			ConsumerAddonID: manifest.ID,
			Contract:        consumer.Contract,
			Range:           consumer.Range,
			Cardinality:     servicebroker.Cardinality(consumer.Cardinality),
			Required:        consumer.Required,
			Selection:       servicebroker.Selection(consumer.Selection),
			Scope:           servicebroker.GlobalScope(),
		}
		if requirement.Cardinality == servicebroker.CardinalityOne {
			handle, err := manager.broker.ConnectOne(ctx, requirement)
			if err != nil {
				if !consumer.Required && optionalServiceError(err) {
					continue
				}
				return nil, fmt.Errorf("%w: %s: %v", ErrServiceResolution, consumer.Contract, err)
			}
			result = append(result, handle)
			continue
		}
		handles, err := manager.broker.ConnectMany(ctx, requirement)
		if err != nil {
			if !consumer.Required && optionalServiceError(err) {
				continue
			}
			return nil, fmt.Errorf("%w: %s: %v", ErrServiceResolution, consumer.Contract, err)
		}
		result = append(result, handles...)
	}
	return result, nil
}

func (manager *Manager) publishServices(
	ctx context.Context,
	report packageinspect.Report,
	generation Generation,
	runtime Runtime,
	previousGenerationID string,
) (bool, error) {
	declarations := providerDeclarations(report)
	if err := manager.broker.ReplaceProviders(ctx, report.Manifest.ID, report.Manifest.Version, declarations); err != nil {
		return false, err
	}
	if len(declarations) == 0 {
		if previousGenerationID != "" {
			manager.broker.DeactivateRuntime(report.Manifest.ID, previousGenerationID)
		}
		return true, nil
	}
	adapters, err := manager.serviceRuntimeAdapters(ctx, report, runtime)
	if err != nil {
		return true, err
	}
	return true, manager.broker.ActivateRuntime(
		ctx, report.Manifest.ID, generation.GenerationID, report.ServiceRegistry(), adapters,
	)
}

func (manager *Manager) activatePublishedServices(
	ctx context.Context,
	report packageinspect.Report,
	generation Generation,
	runtime Runtime,
) error {
	if len(report.Manifest.Services.Provides) == 0 {
		return nil
	}
	adapters, err := manager.serviceRuntimeAdapters(ctx, report, runtime)
	if err != nil {
		return err
	}
	return manager.broker.ActivateRuntime(
		ctx, report.Manifest.ID, generation.GenerationID, report.ServiceRegistry(), adapters,
	)
}

func (manager *Manager) serviceRuntimeAdapters(
	ctx context.Context,
	report packageinspect.Report,
	runtime Runtime,
) (servicebroker.RuntimeAdapters, error) {
	adapters := servicebroker.RuntimeAdapters{Worker: runtime}
	for _, provider := range report.Manifest.Services.Provides {
		if provider.Transport != string(servicebroker.TransportContent) {
			continue
		}
		content, err := manager.effectiveContent(ctx, report)
		if err != nil {
			return servicebroker.RuntimeAdapters{}, err
		}
		caller, err := contenttransport.New(content)
		if err != nil {
			return servicebroker.RuntimeAdapters{}, fmt.Errorf("configure content service: %w", err)
		}
		adapters.Content = caller
		break
	}
	return adapters, nil
}

func (manager *Manager) restoreServices(
	ctx context.Context,
	addonID string,
	previous activeRuntime,
	hasPrevious bool,
	failedGenerationID string,
) error {
	manager.broker.DeactivateRuntime(addonID, failedGenerationID)
	if !hasPrevious {
		return manager.broker.RemoveProviders(ctx, addonID)
	}
	declarations := providerDeclarations(previous.report)
	if err := manager.broker.ReplaceProviders(ctx, addonID, previous.generation.Version, declarations); err != nil {
		return err
	}
	if len(declarations) == 0 {
		return nil
	}
	adapters, err := manager.serviceRuntimeAdapters(ctx, previous.report, previous.runtime)
	if err != nil {
		return err
	}
	return manager.broker.ActivateRuntime(
		ctx, addonID, previous.generation.GenerationID,
		previous.report.ServiceRegistry(), adapters,
	)
}

func (manager *Manager) liveDependents(providerAddonID string) []string {
	dependents := make([]string, 0)
	provider := manager.runtimes[providerAddonID]
	for addonID, active := range manager.runtimes {
		if addonID == providerAddonID {
			continue
		}
		dependent := false
		for _, dependency := range active.report.Manifest.Dependencies {
			if dependency.ID == providerAddonID && versionSatisfies(provider.generation.Version, dependency.Range) {
				dependent = true
				break
			}
		}
		if !dependent {
			for _, handle := range active.services {
				if handle.ProviderAddonID == providerAddonID {
					dependent = true
					break
				}
			}
		}
		if dependent {
			dependents = append(dependents, addonID)
		}
	}
	sort.Strings(dependents)
	return dependents
}
