package campaigndata

import (
	"bytes"
	"encoding/json"
	"fmt"
	"time"

	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
)

type plannedChange struct {
	expected  int64
	requested bool
	kind      campaign.OperationKind
	role      WriteRole
}

type mutationPlanner struct {
	original       map[string]campaign.Record
	current        map[string]campaign.Record
	recordOrder    []string
	changes        map[string]plannedChange
	changeOrder    []string
	requestedOrder []string
	updatedAt      int64
}

func newMutationPlanner(snapshot campaign.Snapshot, now func() time.Time) *mutationPlanner {
	original := make(map[string]campaign.Record, len(snapshot.Records))
	current := make(map[string]campaign.Record, len(snapshot.Records))
	order := make([]string, 0, len(snapshot.Records))
	for _, record := range snapshot.Records {
		target := mutationTarget(record.Collection, record.Key)
		cloned := record
		cloned.Value = append(json.RawMessage(nil), record.Value...)
		original[target] = cloned
		current[target] = cloned
		order = append(order, target)
	}
	return &mutationPlanner{
		original: original, current: current, recordOrder: order,
		changes: make(map[string]plannedChange), updatedAt: now().UTC().UnixMilli(),
	}
}

func (planner *mutationPlanner) applyRequested(role WriteRole, mutation campaign.Mutation) error {
	target := mutationTarget(mutation.Collection, mutation.Key)
	if change, duplicate := planner.changes[target]; duplicate && change.requested {
		return fmt.Errorf("%w: duplicate mutation target", campaign.ErrInvalidTransaction)
	}
	descriptor, ok := campaign.Describe(mutation.Collection)
	if !ok {
		return campaign.ErrInvalidCollection
	}
	if err := campaign.ValidateKey(descriptor, mutation.Key); err != nil {
		return err
	}
	if mutation.ExpectedRevision < 0 {
		return campaign.ErrInvalidTransaction
	}
	existing, found := planner.current[target]
	if role == WritePlayer && descriptor.DMOnlyWrite {
		return forbiddenMutation(mutation)
	}
	if role == WritePlayer && found && (existing.Visibility == campaign.VisibilityDM ||
		mutation.Collection == campaign.Companions && planner.hidden().has(mutation.Collection, mutation.Key)) {
		return campaign.ErrNotFound
	}

	switch mutation.Kind {
	case campaign.Put:
		requestedValue := mutation.Value
		if role == WritePlayer && found {
			var err error
			requestedValue, err = planner.preserveUnavailablePlayerReferences(existing, requestedValue)
			if err != nil {
				return fmt.Errorf("preserve %s:%s references: %w", mutation.Collection, mutation.Key, err)
			}
		}
		value, err := prepareRecordWrite(role, descriptor, existing, found, requestedValue)
		if err != nil {
			return fmt.Errorf("prepare %s:%s: %w", mutation.Collection, mutation.Key, err)
		}
		if descriptor.VisibilityBearing {
			object, err := objectValue(value)
			if err != nil {
				return err
			}
			// All record editors share the server clock, including player writes.
			object["updatedAt"] = planner.updatedAt
			value, err = json.Marshal(object)
			if err != nil {
				return err
			}
		}
		normalized, visibility, err := campaign.NormalizeRecord(descriptor, mutation.Key, value)
		if err != nil {
			return err
		}
		record := existing
		if !found {
			record = campaign.Record{Collection: mutation.Collection, Key: mutation.Key}
			planner.recordOrder = append(planner.recordOrder, target)
		}
		record.Value = normalized
		record.Visibility = visibility
		planner.current[target] = record
	case campaign.Delete:
		if len(mutation.Value) != 0 || mutation.ExpectedRevision == 0 {
			return campaign.ErrInvalidTransaction
		}
		if !found {
			return campaign.ErrNotFound
		}
		delete(planner.current, target)
	default:
		return campaign.ErrInvalidTransaction
	}
	planner.markRequested(target, mutation, role)
	return nil
}

func (planner *mutationPlanner) applyDerivedPolicies() error {
	if err := planner.validatePlayerReferences(); err != nil {
		return err
	}
	for _, target := range planner.requestedOrder {
		change := planner.changes[target]
		if change.kind != campaign.Delete {
			continue
		}
		deleted := planner.original[target]
		if err := planner.deleteReferences(deleted.Collection, deleted.Key); err != nil {
			return err
		}
		if err := planner.removeClues(deleted); err != nil {
			return err
		}
	}
	for _, target := range planner.requestedOrder {
		change := planner.changes[target]
		record, exists := planner.current[target]
		if change.kind == campaign.Put && exists && record.Collection == campaign.Locations {
			if err := planner.synchronizeLocation(record.Key, change.role); err != nil {
				return err
			}
		}
	}
	return nil
}

// hidden reflects the stored campaign, which is what the player was shown.
func (planner *mutationPlanner) hidden() hiddenRecords {
	records := make([]campaign.Record, 0, len(planner.original))
	for _, record := range planner.original {
		records = append(records, record)
	}
	return findHiddenRecords(records)
}

func (planner *mutationPlanner) visibleIdentityIDs() map[campaign.Collection]map[string]struct{} {
	return planner.identityIDs(true)
}

// identityIDs lists the entries that can be referred to, or only those players see.
func (planner *mutationPlanner) identityIDs(publicOnly bool) map[campaign.Collection]map[string]struct{} {
	result := make(map[campaign.Collection]map[string]struct{}, len(identityCollections))
	hidden := hiddenRecords{}
	if publicOnly {
		hidden = planner.hidden()
	}
	for _, collection := range identityCollections {
		result[collection] = make(map[string]struct{})
		for _, record := range planner.records(collection) {
			if publicOnly && (record.Visibility != campaign.VisibilityPublic || hidden.has(collection, record.Key)) {
				continue
			}
			result[collection][record.Key] = struct{}{}
		}
	}
	return result
}

func (planner *mutationPlanner) transaction(actorID string, role WriteRole) (campaign.Transaction, error) {
	if err := planner.prepareActivity(); err != nil {
		return campaign.Transaction{}, err
	}
	mutations := make([]campaign.Mutation, 0, len(planner.changes))
	for _, target := range planner.changeOrder {
		change := planner.changes[target]
		original, originallyExists := planner.original[target]
		current, currentlyExists := planner.current[target]
		if !originallyExists && !currentlyExists {
			if change.requested {
				return campaign.Transaction{}, fmt.Errorf(
					"%w: requested record was removed by compound policy",
					campaign.ErrInvalidTransaction,
				)
			}
			continue
		}
		if originallyExists && currentlyExists && !change.requested && bytes.Equal(original.Value, current.Value) {
			continue
		}
		mutation := campaign.Mutation{
			Collection: current.Collection, Key: current.Key,
			ExpectedRevision: change.expected,
		}
		if !currentlyExists {
			mutation.Kind = campaign.Delete
			mutation.Collection = original.Collection
			mutation.Key = original.Key
		} else {
			mutation.Kind = campaign.Put
			mutation.Value = append(json.RawMessage(nil), current.Value...)
		}
		mutations = append(mutations, mutation)
	}
	if len(mutations) == 0 || len(mutations) > MaximumRequestedMutations {
		return campaign.Transaction{}, fmt.Errorf(
			"%w: compound plan contains %d mutations",
			campaign.ErrInvalidTransaction,
			len(mutations),
		)
	}
	return campaign.Transaction{ActorID: actorID, Role: campaign.Role(role), Mutations: mutations}, nil
}

func (planner *mutationPlanner) receipt(commit campaign.Commit) campaign.Commit {
	results := make([]campaign.MutationResult, 0, len(planner.requestedOrder))
	requested := make(map[string]struct{}, len(planner.requestedOrder))
	for _, target := range planner.requestedOrder {
		requested[target] = struct{}{}
	}
	for _, result := range commit.Results {
		if _, ok := requested[mutationTarget(result.Collection, result.Key)]; ok {
			results = append(results, result)
		}
	}
	commit.Results = results
	return commit
}

func (planner *mutationPlanner) markRequested(
	target string,
	mutation campaign.Mutation,
	role WriteRole,
) {
	if _, exists := planner.changes[target]; !exists {
		planner.changeOrder = append(planner.changeOrder, target)
	}
	planner.changes[target] = plannedChange{
		expected: mutation.ExpectedRevision, requested: true,
		kind: mutation.Kind, role: role,
	}
	planner.requestedOrder = append(planner.requestedOrder, target)
}

func (planner *mutationPlanner) markDerived(target string) {
	if _, exists := planner.changes[target]; exists {
		return
	}
	original, exists := planner.original[target]
	if !exists {
		return
	}
	planner.changes[target] = plannedChange{expected: original.Revision}
	planner.changeOrder = append(planner.changeOrder, target)
}

func (planner *mutationPlanner) updateEachObject(
	collection campaign.Collection,
	update func(map[string]any) bool,
) error {
	for _, record := range planner.records(collection) {
		if err := planner.updateObject(collection, record.Key, update); err != nil {
			return err
		}
	}
	return nil
}

func (planner *mutationPlanner) updateObject(
	collection campaign.Collection,
	key string,
	update func(map[string]any) bool,
) error {
	record, exists := planner.record(collection, key)
	if !exists {
		return nil
	}
	value, err := objectValue(record.Value)
	if err != nil {
		return err
	}
	if !update(value) {
		return nil
	}
	return planner.storeObject(record, value)
}

func (planner *mutationPlanner) storeObject(record campaign.Record, value map[string]any) error {
	value["updatedAt"] = planner.updatedAt
	body, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return planner.storeRaw(record, body)
}

func (planner *mutationPlanner) storeRaw(record campaign.Record, value json.RawMessage) error {
	descriptor, _ := campaign.Describe(record.Collection)
	normalized, visibility, err := campaign.NormalizeRecord(descriptor, record.Key, value)
	if err != nil {
		return err
	}
	record.Value = normalized
	record.Visibility = visibility
	target := mutationTarget(record.Collection, record.Key)
	planner.current[target] = record
	planner.markDerived(target)
	return nil
}

func (planner *mutationPlanner) deleteDerived(record campaign.Record) error {
	target := mutationTarget(record.Collection, record.Key)
	if change, requested := planner.changes[target]; requested && change.requested && change.kind == campaign.Put {
		return fmt.Errorf("%w: requested record references a deleted entity", campaign.ErrInvalidTransaction)
	}
	delete(planner.current, target)
	planner.markDerived(target)
	return nil
}

func (planner *mutationPlanner) record(
	collection campaign.Collection,
	key string,
) (campaign.Record, bool) {
	record, exists := planner.current[mutationTarget(collection, key)]
	return record, exists
}

func (planner *mutationPlanner) records(collection campaign.Collection) []campaign.Record {
	result := make([]campaign.Record, 0)
	for _, target := range planner.recordOrder {
		record, exists := planner.current[target]
		if !exists || record.Collection != collection {
			continue
		}
		result = append(result, record)
	}
	return result
}
