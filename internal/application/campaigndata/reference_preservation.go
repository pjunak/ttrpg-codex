package campaigndata

import (
	"encoding/json"
	"fmt"

	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
)

func (planner *mutationPlanner) validatePlayerReferences() error {
	ids := planner.visibleIdentityIDs()
	targetKinds, err := planner.relationshipTargetKinds()
	if err != nil {
		return err
	}
	for _, target := range planner.requestedOrder {
		change := planner.changes[target]
		record, exists := planner.current[target]
		if !exists || change.kind != campaign.Put || change.role != WritePlayer {
			continue
		}
		value, err := objectValue(record.Value)
		if err != nil {
			return err
		}
		originalValue := map[string]any{}
		if original, found := planner.original[target]; found {
			originalValue, err = objectValue(original.Value)
			if err != nil {
				return err
			}
		}
		valid := true
		for _, reference := range campaign.ReferenceFields(record.Collection) {
			valid = valid && validReference(value[reference.Field], reference,
				preservedIDs(ids[reference.Target], originalValue[reference.Field], reference))
		}
		switch record.Collection {
		case campaign.Mysteries:
			valid = valid && validClues(value, originalValue, ids)
		case campaign.Companions:
			ownerType, _ := value["ownerType"].(string)
			originalOwnerType, _ := originalValue["ownerType"].(string)
			originalOwnerID := any(nil)
			if ownerType == originalOwnerType {
				originalOwnerID = originalValue["ownerId"]
			}
			switch ownerType {
			case "", "none", "party":
			case "character":
				valid = validScalarReference(value["ownerId"], preservedReferenceIDs(ids[campaign.Characters], originalOwnerID))
			case "faction":
				valid = validScalarReference(value["ownerId"], preservedReferenceIDs(ids[campaign.Factions], originalOwnerID))
			default:
				valid = false
			}
		case campaign.Relationships:
			typeID, _ := value["type"].(string)
			targetCollection := targetKinds[typeID]
			if targetCollection == "" {
				targetCollection = campaign.Characters
			}
			valid = validScalarReference(value["source"], ids[campaign.Characters]) &&
				validScalarReference(value["target"], ids[targetCollection])
		}
		if !valid {
			return fmt.Errorf(
				"%w: player %s record contains an unavailable reference",
				campaign.ErrInvalidRecord,
				record.Collection,
			)
		}
	}
	return nil
}

// preserveUnavailablePlayerReferences puts role-filtered references back before
// a full-record player write. A player can edit the visible part of a record,
// but cannot intentionally clear, replace, or probe a reference they were not
// allowed to receive in the campaign projection.
func (planner *mutationPlanner) preserveUnavailablePlayerReferences(
	existing campaign.Record,
	incomingRaw json.RawMessage,
) (json.RawMessage, error) {
	incoming, err := objectValue(incomingRaw)
	if err != nil {
		return nil, err
	}
	current, err := objectValue(existing.Value)
	if err != nil {
		return nil, err
	}
	ids := planner.visibleIdentityIDs()

	for _, reference := range campaign.ReferenceFields(existing.Collection) {
		visible := ids[reference.Target]
		switch reference.Kind {
		case campaign.ReferenceOne:
			preserveUnavailableScalar(incoming, current, reference, visible)
		case campaign.ReferenceMany:
			preserveUnavailableStrings(incoming, current, reference.Field, visible)
		case campaign.ReferenceObjects:
			preserveUnavailableObjects(incoming, current, reference.Field, reference.IDField, visible)
		}
	}
	if existing.Collection == campaign.Companions {
		preserveUnavailableOwner(incoming, current, ids)
	}
	if existing.Collection == campaign.Mysteries {
		preserveHiddenClues(incoming, current, ids)
	}
	planner.hidden().restoreHiddenLinks(incoming, current)

	body, err := json.Marshal(incoming)
	if err != nil {
		return nil, campaign.ErrInvalidRecord
	}
	return body, nil
}

func preserveUnavailableScalar(
	incoming,
	current map[string]any,
	reference campaign.ReferenceField,
	visible map[string]struct{},
) {
	id, _ := current[reference.Field].(string)
	if id == "" || validScalarReference(id, visible, reference.Reserved...) {
		return
	}
	// The projection omits the hidden reference and its dependent fields, so
	// keep them as a unit, including the absence of coordinates or a rank.
	for _, field := range append([]string{reference.Field}, reference.Dependents()...) {
		if value, exists := current[field]; exists {
			incoming[field] = value
		} else {
			delete(incoming, field)
		}
	}
}

func preserveUnavailableStrings(
	incoming,
	current map[string]any,
	field string,
	visible map[string]struct{},
) {
	preserved := unavailableStringReferences(current[field], visible)
	if len(preserved) == 0 {
		return
	}
	values, ok := incoming[field].([]any)
	if !ok && incoming[field] != nil {
		return
	}
	merged := make([]any, 0, len(values)+len(preserved))
	seen := make(map[string]struct{}, len(values)+len(preserved))
	for _, candidate := range values {
		id, ok := candidate.(string)
		if !ok {
			merged = append(merged, candidate)
			continue
		}
		if _, available := visible[id]; !available {
			continue
		}
		if _, duplicate := seen[id]; duplicate {
			continue
		}
		seen[id] = struct{}{}
		merged = append(merged, id)
	}
	for _, id := range preserved {
		if _, duplicate := seen[id]; duplicate {
			continue
		}
		seen[id] = struct{}{}
		merged = append(merged, id)
	}
	incoming[field] = merged
}

func preserveUnavailableObjects(
	incoming,
	current map[string]any,
	field,
	idField string,
	visible map[string]struct{},
) {
	preserved := unavailableObjectReferences(current[field], idField, visible)
	if len(preserved) == 0 {
		return
	}
	values, ok := incoming[field].([]any)
	if !ok && incoming[field] != nil {
		return
	}
	merged := make([]any, 0, len(values)+len(preserved))
	seen := make(map[string]struct{}, len(values)+len(preserved))
	for _, candidate := range values {
		object, objectOK := candidate.(map[string]any)
		id, idOK := object[idField].(string)
		if !objectOK || !idOK {
			merged = append(merged, candidate)
			continue
		}
		if _, available := visible[id]; !available {
			continue
		}
		if _, duplicate := seen[id]; duplicate {
			continue
		}
		seen[id] = struct{}{}
		merged = append(merged, object)
	}
	for _, object := range preserved {
		id, _ := object[idField].(string)
		if _, duplicate := seen[id]; duplicate {
			continue
		}
		seen[id] = struct{}{}
		merged = append(merged, object)
	}
	incoming[field] = merged
}

func preserveUnavailableOwner(
	incoming,
	current map[string]any,
	visible map[campaign.Collection]map[string]struct{},
) {
	ownerType, _ := current["ownerType"].(string)
	ownerID, _ := current["ownerId"].(string)
	var allowed map[string]struct{}
	switch ownerType {
	case "character":
		allowed = visible[campaign.Characters]
	case "faction":
		allowed = visible[campaign.Factions]
	default:
		return
	}
	if ownerID == "" {
		return
	}
	if _, available := allowed[ownerID]; available {
		return
	}
	incoming["ownerType"] = ownerType
	incoming["ownerId"] = ownerID
}

func unavailableStringReferences(value any, visible map[string]struct{}) []string {
	values, _ := value.([]any)
	result := make([]string, 0, len(values))
	for _, candidate := range values {
		id, ok := candidate.(string)
		if !ok || id == "" {
			continue
		}
		if _, available := visible[id]; !available {
			result = append(result, id)
		}
	}
	return result
}

func unavailableObjectReferences(value any, idField string, visible map[string]struct{}) []map[string]any {
	values, _ := value.([]any)
	result := make([]map[string]any, 0, len(values))
	for _, candidate := range values {
		object, ok := candidate.(map[string]any)
		if !ok {
			continue
		}
		id, ok := object[idField].(string)
		if !ok || id == "" {
			continue
		}
		if _, available := visible[id]; !available {
			result = append(result, object)
		}
	}
	return result
}

func preservedReferenceIDs(visible map[string]struct{}, original any) map[string]struct{} {
	result := cloneReferenceIDs(visible)
	if id, ok := original.(string); ok && id != "" {
		result[id] = struct{}{}
	}
	return result
}

func preservedStringReferenceIDs(visible map[string]struct{}, original any) map[string]struct{} {
	result := cloneReferenceIDs(visible)
	values, _ := original.([]any)
	for _, candidate := range values {
		if id, ok := candidate.(string); ok && id != "" {
			result[id] = struct{}{}
		}
	}
	return result
}

func preservedObjectReferenceIDs(
	visible map[string]struct{},
	original any,
	idField string,
) map[string]struct{} {
	result := cloneReferenceIDs(visible)
	values, _ := original.([]any)
	for _, candidate := range values {
		object, ok := candidate.(map[string]any)
		if !ok {
			continue
		}
		if id, ok := object[idField].(string); ok && id != "" {
			result[id] = struct{}{}
		}
	}
	return result
}

func cloneReferenceIDs(values map[string]struct{}) map[string]struct{} {
	result := make(map[string]struct{}, len(values)+1)
	for id := range values {
		result[id] = struct{}{}
	}
	return result
}

func validScalarReference(
	value any,
	visible map[string]struct{},
	reserved ...string,
) bool {
	if value == nil || value == "" {
		return true
	}
	id, ok := value.(string)
	if !ok {
		return false
	}
	for _, candidate := range reserved {
		if id == candidate {
			return true
		}
	}
	_, exists := visible[id]
	return exists
}

func validStringReferences(value any, visible map[string]struct{}) bool {
	if value == nil {
		return true
	}
	values, ok := value.([]any)
	if !ok {
		return false
	}
	for _, candidate := range values {
		id, ok := candidate.(string)
		if !ok {
			return false
		}
		if _, exists := visible[id]; !exists {
			return false
		}
	}
	return true
}

func validObjectReferences(value any, idField string, visible map[string]struct{}) bool {
	if value == nil {
		return true
	}
	values, ok := value.([]any)
	if !ok {
		return false
	}
	for _, candidate := range values {
		object, ok := candidate.(map[string]any)
		if !ok || !validScalarReference(object[idField], visible) || object[idField] == "" {
			return false
		}
	}
	return true
}

func validReference(value any, reference campaign.ReferenceField, visible map[string]struct{}) bool {
	switch reference.Kind {
	case campaign.ReferenceMany:
		return validStringReferences(value, visible)
	case campaign.ReferenceObjects:
		return validObjectReferences(value, reference.IDField, visible)
	default:
		return validScalarReference(value, visible, reference.Reserved...)
	}
}

func preservedIDs(visible map[string]struct{}, original any, reference campaign.ReferenceField) map[string]struct{} {
	switch reference.Kind {
	case campaign.ReferenceMany:
		return preservedStringReferenceIDs(visible, original)
	case campaign.ReferenceObjects:
		return preservedObjectReferenceIDs(visible, original, reference.IDField)
	default:
		return preservedReferenceIDs(visible, original)
	}
}
