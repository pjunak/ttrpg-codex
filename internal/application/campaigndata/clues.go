package campaigndata

import (
	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
)

// A mystery's clue may name the entry it is about in "collection" and "key",
// which can be any entry with a page. ReferenceField cannot describe that, so
// these functions do for clues what the reference table does for other fields.

func clueTarget(clue map[string]any) (campaign.Collection, string) {
	collection, _ := clue["collection"].(string)
	key, _ := clue["key"].(string)
	if key == "" {
		return "", ""
	}
	return campaign.Collection(collection), key
}

// editClues runs edit on every clue; edit returns false to remove the clue.
func editClues(value map[string]any, edit func(map[string]any) bool) {
	clues, ok := value["clues"].([]any)
	if !ok {
		return
	}
	kept := make([]any, 0, len(clues))
	for _, item := range clues {
		if clue, ok := item.(map[string]any); !ok || edit(clue) {
			kept = append(kept, item)
		}
	}
	value["clues"] = kept
}

// hideClues leaves out clues about entries the reader may not see.
func hideClues(value map[string]any, ids map[campaign.Collection]map[string]struct{}) {
	editClues(value, func(clue map[string]any) bool {
		collection, key := clueTarget(clue)
		_, visible := ids[collection][key]
		return key == "" || visible
	})
}

// detachClue keeps what a clue says when its entry is gone.
func detachClue(clue map[string]any, name string) bool {
	delete(clue, "collection")
	delete(clue, "key")
	if text, _ := clue["text"].(string); text == "" {
		clue["text"] = name
	}
	return clue["text"] != ""
}

func detachMissingClues(value map[string]any, ids map[campaign.Collection]map[string]struct{}) {
	editClues(value, func(clue map[string]any) bool {
		collection, key := clueTarget(clue)
		if _, exists := ids[collection][key]; key == "" || exists {
			return true
		}
		return detachClue(clue, key)
	})
}

// preserveHiddenClues puts back the clues a player save could not include.
func preserveHiddenClues(incoming, current map[string]any, ids map[campaign.Collection]map[string]struct{}) {
	hidden := []any{}
	stored, _ := current["clues"].([]any)
	for _, item := range stored {
		clue, _ := item.(map[string]any)
		collection, key := clueTarget(clue)
		if _, visible := ids[collection][key]; key != "" && !visible {
			hidden = append(hidden, item)
		}
	}
	if len(hidden) == 0 {
		return
	}
	hideClues(incoming, ids)
	clues, _ := incoming["clues"].([]any)
	incoming["clues"] = append(clues, hidden...)
}

// validClues says whether a player's clues are all about entries players see,
// apart from those the entry already had.
func validClues(value, original map[string]any, ids map[campaign.Collection]map[string]struct{}) bool {
	known := map[string]struct{}{}
	stored, _ := original["clues"].([]any)
	for _, item := range stored {
		clue, _ := item.(map[string]any)
		if collection, key := clueTarget(clue); key != "" {
			known[mutationTarget(collection, key)] = struct{}{}
		}
	}
	valid := true
	editClues(value, func(clue map[string]any) bool {
		collection, key := clueTarget(clue)
		_, visible := ids[collection][key]
		_, preserved := known[mutationTarget(collection, key)]
		valid = valid && (key == "" || visible || preserved)
		return true
	})
	return valid
}

// removeClues keeps the words of clues about a deleted entry. A clue about an
// entry players could not see goes with it, so its name stays unknown.
func (planner *mutationPlanner) removeClues(deleted campaign.Record) error {
	hidden := deleted.Visibility == campaign.VisibilityDM || planner.hidden().has(deleted.Collection, deleted.Key)
	name := deleted.Key
	if value, err := objectValue(deleted.Value); err == nil {
		if stored, _ := value["name"].(string); stored != "" {
			name = stored
		}
	}
	return planner.updateEachObject(campaign.Mysteries, func(value map[string]any) bool {
		changed := false
		editClues(value, func(clue map[string]any) bool {
			collection, key := clueTarget(clue)
			if collection != deleted.Collection || key != deleted.Key {
				return true
			}
			changed = true
			return !hidden && detachClue(clue, name)
		})
		return changed
	})
}
