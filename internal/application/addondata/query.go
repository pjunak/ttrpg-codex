package addondata

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"github.com/pjunak/ttrpg-codex/internal/addons/datacontract"
)

func prepareConditions(
	description datacontract.Description,
	conditions []QueryCondition,
) ([]preparedCondition, error) {
	declared := make(map[string]struct{}, len(description.Indexes))
	for _, index := range description.Indexes {
		declared[index.Path] = struct{}{}
	}
	result := make([]preparedCondition, 0, len(conditions))
	seen := make(map[string]struct{}, len(conditions))
	for _, condition := range conditions {
		if _, allowed := declared[condition.Path]; !allowed {
			return nil, fmt.Errorf("%w: query path %q is not a declared index", ErrInvalidRequest, condition.Path)
		}
		if _, duplicate := seen[condition.Path]; duplicate || !json.Valid(condition.Equals) {
			return nil, ErrInvalidRequest
		}
		seen[condition.Path] = struct{}{}
		var value any
		decoder := json.NewDecoder(strings.NewReader(string(condition.Equals)))
		decoder.UseNumber()
		if err := decoder.Decode(&value); err != nil {
			return nil, ErrInvalidRequest
		}
		canonical, err := json.Marshal(value)
		if err != nil {
			return nil, ErrInvalidRequest
		}
		result = append(result, preparedCondition{path: condition.Path, canonical: string(canonical)})
	}
	return result, nil
}

func matchesConditions(body json.RawMessage, conditions []preparedCondition) (bool, error) {
	for _, condition := range conditions {
		value, found, err := jsonPointer(body, condition.path)
		if err != nil {
			return false, err
		}
		if !found {
			return false, nil
		}
		canonical, err := json.Marshal(value)
		if err != nil {
			return false, err
		}
		if string(canonical) != condition.canonical {
			return false, nil
		}
	}
	return true, nil
}

func jsonPointer(body json.RawMessage, pointer string) (any, bool, error) {
	if pointer == "" {
		var value any
		if err := json.Unmarshal(body, &value); err != nil {
			return nil, false, err
		}
		return value, true, nil
	}
	if !strings.HasPrefix(pointer, "/") {
		return nil, false, ErrInvalidRequest
	}
	var current any
	decoder := json.NewDecoder(strings.NewReader(string(body)))
	decoder.UseNumber()
	if err := decoder.Decode(&current); err != nil {
		return nil, false, err
	}
	for _, encoded := range strings.Split(pointer[1:], "/") {
		token := strings.ReplaceAll(strings.ReplaceAll(encoded, "~1", "/"), "~0", "~")
		switch value := current.(type) {
		case map[string]any:
			var exists bool
			current, exists = value[token]
			if !exists {
				return nil, false, nil
			}
		case []any:
			index, err := strconv.Atoi(token)
			if err != nil || index < 0 || index >= len(value) {
				return nil, false, nil
			}
			current = value[index]
		default:
			return nil, false, nil
		}
	}
	return current, true, nil
}
