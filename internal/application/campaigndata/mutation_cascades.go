package campaigndata

import (
	"encoding/json"
	"fmt"
	"sort"

	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
	"github.com/pjunak/ttrpg-codex/sdk/go/jsonexact"
)

// deleteReferences removes every reference to a deleted record: declared
// reference fields, relationships and companion owners pointing at it, and
// the map settings of a deleted location.
func (planner *mutationPlanner) deleteReferences(collection campaign.Collection, id string) error {
	if collection == campaign.Characters || collection == campaign.Locations {
		if err := planner.deleteRelationships(collection, id); err != nil {
			return err
		}
	}
	for _, descriptor := range campaign.Descriptors() {
		for _, reference := range campaign.ReferenceFields(descriptor.Name) {
			if reference.Target != collection {
				continue
			}
			if err := planner.updateEachObject(descriptor.Name, func(value map[string]any) bool {
				return removeReference(value, reference, id)
			}); err != nil {
				return err
			}
		}
	}
	if ownerType := companionOwnerType(collection); ownerType != "" {
		if err := planner.updateEachObject(campaign.Companions, func(value map[string]any) bool {
			if value["ownerType"] != ownerType || value["ownerId"] != id {
				return false
			}
			value["ownerType"] = "none"
			value["ownerId"] = ""
			return true
		}); err != nil {
			return err
		}
	}
	if collection == campaign.Locations {
		return planner.removeLocationSettings(id)
	}
	return nil
}

func (planner *mutationPlanner) deleteRelationships(collection campaign.Collection, id string) error {
	targetKinds, err := planner.relationshipTargetKinds()
	if err != nil {
		return err
	}
	for _, record := range planner.records(campaign.Relationships) {
		value, err := objectValue(record.Value)
		if err != nil {
			return err
		}
		source, _ := value["source"].(string)
		target, _ := value["target"].(string)
		typeID, _ := value["type"].(string)
		targetsLocation := targetKinds[typeID] == campaign.Locations
		removed := collection == campaign.Characters && (source == id || !targetsLocation && target == id) ||
			collection == campaign.Locations && targetsLocation && target == id
		if removed {
			if err := planner.deleteDerived(record); err != nil {
				return err
			}
		}
	}
	return nil
}

func companionOwnerType(collection campaign.Collection) string {
	switch collection {
	case campaign.Characters:
		return "character"
	case campaign.Factions:
		return "faction"
	default:
		return ""
	}
}

// removeReference clears one declared reference to a deleted record. A map
// placement goes with its parent, since its coordinates belong to that map.
func removeReference(value map[string]any, reference campaign.ReferenceField, id string) bool {
	switch reference.Kind {
	case campaign.ReferenceMany:
		return removeString(value, reference.Field, id)
	case campaign.ReferenceObjects:
		return filterObjectArray(value, reference.Field, reference.IDField, id)
	}
	if value[reference.Field] != id {
		return false
	}
	if len(reference.Placement) > 0 {
		delete(value, reference.Field)
		for _, field := range reference.Placement {
			delete(value, field)
		}
		return true
	}
	value[reference.Field] = reference.Deleted
	for _, field := range reference.Clears {
		value[field] = ""
	}
	return true
}

func (planner *mutationPlanner) synchronizeLocation(id string, role WriteRole) error {
	record, exists := planner.record(campaign.Locations, id)
	if !exists {
		return nil
	}
	value, err := objectValue(record.Value)
	if err != nil {
		return err
	}
	desired := stringSet(value["connections"])
	delete(desired, id)
	existingConnections := map[string]struct{}{}
	if original, exists := planner.original[mutationTarget(campaign.Locations, id)]; exists {
		originalValue, err := objectValue(original.Value)
		if err != nil {
			return err
		}
		existingConnections = stringSet(originalValue["connections"])
	}
	valid := make(map[string]struct{})
	for _, peer := range planner.records(campaign.Locations) {
		if peer.Key == id {
			continue
		}
		editable := role == WriteDM || peer.Visibility == campaign.VisibilityPublic
		_, requested := desired[peer.Key]
		_, preserved := existingConnections[peer.Key]
		connected := requested
		if !editable {
			connected = preserved
		}
		if connected {
			valid[peer.Key] = struct{}{}
		}
		if !editable {
			continue
		}
		if err := planner.updateObject(campaign.Locations, peer.Key, func(peerValue map[string]any) bool {
			return setStringMembership(peerValue, "connections", id, connected)
		}); err != nil {
			return err
		}
	}
	ordered := make([]any, 0, len(valid))
	for _, peer := range planner.records(campaign.Locations) {
		if _, ok := valid[peer.Key]; ok {
			ordered = append(ordered, peer.Key)
		}
	}
	if !equalStringArray(value["connections"], ordered) {
		value["connections"] = ordered
		return planner.storeObject(record, value)
	}
	return nil
}

func (planner *mutationPlanner) removeLocationSettings(id string) error {
	if record, exists := planner.record(campaign.Settings, "mapViews"); exists {
		var values []any
		if err := jsonexact.DecodeValue(record.Value, &values); err != nil {
			return fmt.Errorf("%w: settings:mapViews must be an array", campaign.ErrInvalidRecord)
		}
		filtered := make([]any, 0, len(values))
		for _, candidate := range values {
			value, ok := candidate.(map[string]any)
			if ok && value["parentId"] == id {
				continue
			}
			filtered = append(filtered, candidate)
		}
		if len(filtered) != len(values) {
			body, _ := json.Marshal(filtered)
			if err := planner.storeRaw(record, body); err != nil {
				return err
			}
		}
	}
	if record, exists := planner.record(campaign.Settings, "mapConfigs"); exists {
		var values map[string]any
		if err := jsonexact.DecodeValue(record.Value, &values); err != nil || values == nil {
			return fmt.Errorf("%w: settings:mapConfigs must be an object", campaign.ErrInvalidRecord)
		}
		key := "local-" + id
		if _, exists := values[key]; exists {
			delete(values, key)
			body, _ := json.Marshal(values)
			return planner.storeRaw(record, body)
		}
	}
	return nil
}

func (planner *mutationPlanner) relationshipTargetKinds() (map[string]campaign.Collection, error) {
	return relationshipTargetKinds(planner.records(campaign.Settings))
}

func removeString(value map[string]any, field, id string) bool {
	values, ok := value[field].([]any)
	if !ok {
		return false
	}
	filtered := make([]any, 0, len(values))
	changed := false
	for _, candidate := range values {
		if candidate == id {
			changed = true
			continue
		}
		filtered = append(filtered, candidate)
	}
	if changed {
		value[field] = filtered
	}
	return changed
}

func filterObjectArray(value map[string]any, field, idField, id string) bool {
	values, ok := value[field].([]any)
	if !ok {
		return false
	}
	filtered := make([]any, 0, len(values))
	changed := false
	for _, candidate := range values {
		object, ok := candidate.(map[string]any)
		if ok && object[idField] == id {
			changed = true
			continue
		}
		filtered = append(filtered, candidate)
	}
	if changed {
		value[field] = filtered
	}
	return changed
}

func stringSet(value any) map[string]struct{} {
	result := make(map[string]struct{})
	values, _ := value.([]any)
	for _, candidate := range values {
		if id, ok := candidate.(string); ok && id != "" {
			result[id] = struct{}{}
		}
	}
	return result
}

func setStringMembership(value map[string]any, field, id string, present bool) bool {
	values := stringSet(value[field])
	_, exists := values[id]
	if present == exists {
		return false
	}
	if present {
		values[id] = struct{}{}
	} else {
		delete(values, id)
	}
	ordered := make([]string, 0, len(values))
	for candidate := range values {
		ordered = append(ordered, candidate)
	}
	sort.Strings(ordered)
	result := make([]any, len(ordered))
	for index, candidate := range ordered {
		result[index] = candidate
	}
	value[field] = result
	return true
}

func equalStringArray(value any, expected []any) bool {
	current, ok := value.([]any)
	if !ok || len(current) != len(expected) {
		return false
	}
	for index := range current {
		if current[index] != expected[index] {
			return false
		}
	}
	return true
}
