package addondata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/pjunak/ttrpg-codex/internal/addons/datacontract"
	"github.com/pjunak/ttrpg-codex/internal/addons/datalifecycle"
)

func (service *Service) ReviewActivation(
	ctx context.Context,
	addonID string,
	registry *datacontract.Registry,
) ([]datalifecycle.Issue, error) {
	service.mu.RLock()
	defer service.mu.RUnlock()
	return service.reviewActivationLocked(ctx, addonID, registry)
}

func (service *Service) BeginActivation(
	ctx context.Context,
	addonID string,
	generation string,
	registry *datacontract.Registry,
) (datalifecycle.Transition, error) {
	service.mu.Lock()
	if err := ctx.Err(); err != nil {
		service.mu.Unlock()
		return nil, err
	}
	issues, err := service.reviewActivationLocked(ctx, addonID, registry)
	if err != nil {
		service.mu.Unlock()
		return nil, err
	}
	if len(issues) != 0 {
		service.mu.Unlock()
		return nil, fmt.Errorf("%w: %s", ErrMigrationRequired, issues[0].Message)
	}
	return &transition{
		service: service, addonID: addonID,
		next: &activeRegistry{generation: generation, registry: registry},
	}, nil
}

func (service *Service) BeginDeactivation(addonID string, generation string) datalifecycle.Transition {
	service.mu.Lock()
	current, exists := service.active[addonID]
	remove := exists && current.generation == generation
	return &transition{service: service, addonID: addonID, remove: remove}
}

func (service *Service) reviewActivationLocked(
	ctx context.Context,
	addonID string,
	registry *datacontract.Registry,
) ([]datalifecycle.Issue, error) {
	if addonID == "" || registry == nil {
		return nil, ErrInvalidRequest
	}
	snapshot, err := service.repository.SnapshotAddon(ctx, addonID)
	if err != nil {
		return nil, err
	}
	issues := make([]datalifecycle.Issue, 0)
	appendIssue := func(issue datalifecycle.Issue) {
		if len(issues) < MaximumLifecycleIssues {
			issues = append(issues, issue)
		}
	}
	for _, state := range snapshot.States {
		if !state.Materialized {
			continue
		}
		description, err := registry.Description(state.Kind, state.DataID)
		if errors.Is(err, datacontract.ErrDefinitionNotFound) {
			appendIssue(datalifecycle.Issue{
				Code: "DATA_DEFINITION_REMOVED", Kind: state.Kind, DataID: state.DataID,
				Message: fmt.Sprintf("%s %q still owns campaign data but is not declared by the target package", state.Kind, state.DataID),
			})
			continue
		}
		if err != nil {
			return nil, err
		}
		if hasUniqueIndex(description.Indexes) {
			values := make(map[string]json.RawMessage)
			for _, document := range snapshot.Documents {
				if document.Kind == state.Kind && document.DataID == state.DataID {
					values[document.Key] = document.Value
				}
			}
			if err := validateUniqueValues(description, values); errors.Is(err, ErrUniqueIndexConflict) {
				appendIssue(datalifecycle.Issue{Code: "UNIQUE_INDEX_CONFLICT", Kind: state.Kind, DataID: state.DataID, Message: "Saved values conflict with a target unique index."})
			} else if err != nil {
				return nil, err
			}
		}
		if state.SchemaVersion != description.SchemaVersion || state.SchemaSHA256 != description.SchemaSHA256 ||
			state.Target != description.Target || state.Keyed != description.Keyed {
			appendIssue(datalifecycle.Issue{
				Code: "DATA_MIGRATION_REQUIRED", Kind: state.Kind, DataID: state.DataID,
				Message: fmt.Sprintf("%s %q has stored data under a different schema, key mode, or target", state.Kind, state.DataID),
			})
		}
	}
	for _, document := range snapshot.Documents {
		if _, err := registry.Description(document.Kind, document.DataID); err != nil {
			continue
		}
		if err := registry.Validate(document.Kind, document.DataID, document.Value); err != nil {
			appendIssue(datalifecycle.Issue{
				Code: "INVALID_STORED_DOCUMENT", Kind: document.Kind, DataID: document.DataID,
				Message: fmt.Sprintf("%s %q contains document %q that fails the target schema", document.Kind, document.DataID, document.Key),
			})
		}
	}
	return issues, nil
}

func (value *transition) Commit() {
	value.once.Do(func() {
		if value.next != nil {
			value.service.active[value.addonID] = *value.next
		} else if value.remove {
			delete(value.service.active, value.addonID)
		}
		value.service.mu.Unlock()
	})
}

func (value *transition) Rollback() {
	value.once.Do(func() { value.service.mu.Unlock() })
}
