package campaigndata

import (
	"encoding/json"
	"net/url"
	"regexp"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"

	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
)

// linkPages maps the names an article link may use for a collection, in the
// order the browser resolves a bare name. Keep it in step with campaignPages
// in frontend/src/app/routes.ts; the first name is the page's address.
var linkPages = []struct {
	collection campaign.Collection
	names      []string
}{
	{campaign.Characters, []string{"characters", "character"}},
	{campaign.Locations, []string{"locations", "location"}},
	{campaign.Events, []string{"events", "event"}},
	{campaign.Mysteries, []string{"mysteries", "mystery"}},
	{campaign.Factions, []string{"factions", "faction"}},
	{campaign.Pantheon, []string{"pantheon", "deity"}},
	{campaign.Artifacts, []string{"artifacts", "artifact"}},
	{campaign.Creatures, []string{"creatures", "creature"}},
	{campaign.HistoricalEvents, []string{"history", "historicalevents", "historical event"}},
	{campaign.Companions, []string{"companions", "companion"}},
}

var (
	wikiLink     = regexp.MustCompile(`\[\[([^\]|\n]{1,200})(?:\|([^\]\n]{1,300}))?\]\]`)
	markdownLink = regexp.MustCompile(`\[([^\[\]\n]*)\]\(<?(/[^)\s>]+)>?(?:[ \t]+"[^"\n]*")?\)`)
)

// hiddenRecords knows which records players may not learn about, so every
// mention of them can be left out of the public projection.
type hiddenRecords struct {
	keys         map[campaign.Collection]map[string]struct{}
	names        map[campaign.Collection]map[string]struct{}
	visibleNames map[campaign.Collection]map[string]struct{}
	// Character titles, which a link may use when no record has that name.
	titles, visibleTitles map[string]struct{}
}

func findHiddenRecords(records []campaign.Record) hiddenRecords {
	hidden := hiddenRecords{
		keys:          make(map[campaign.Collection]map[string]struct{}),
		names:         make(map[campaign.Collection]map[string]struct{}),
		visibleNames:  make(map[campaign.Collection]map[string]struct{}),
		titles:        make(map[string]struct{}),
		visibleTitles: make(map[string]struct{}),
	}
	for _, page := range linkPages {
		hidden.keys[page.collection] = make(map[string]struct{})
		hidden.names[page.collection] = make(map[string]struct{})
		hidden.visibleNames[page.collection] = make(map[string]struct{})
	}
	for _, record := range records {
		if keys, linkable := hidden.keys[record.Collection]; linkable && record.Visibility == campaign.VisibilityDM {
			keys[record.Key] = struct{}{}
		}
	}
	for _, record := range records {
		if _, linkable := hidden.keys[record.Collection]; !linkable {
			continue
		}
		var value map[string]json.RawMessage
		_ = json.Unmarshal(record.Value, &value)
		if record.Collection == campaign.Companions && hidden.ownerHidden(value) {
			hidden.keys[campaign.Companions][record.Key] = struct{}{}
		}
		if title := linkTitle(record.Collection, value); title != "" {
			if hidden.has(record.Collection, record.Key) {
				hidden.titles[title] = struct{}{}
			} else {
				hidden.visibleTitles[title] = struct{}{}
			}
		}
		name := linkName(rawString(value["name"]))
		if name == "" {
			continue
		}
		if hidden.has(record.Collection, record.Key) {
			hidden.names[record.Collection][name] = struct{}{}
		} else {
			hidden.visibleNames[record.Collection][name] = struct{}{}
		}
	}
	return hidden
}

// linkTitle is a title that may name a character in a link. A party member's
// holds the class. Keep it in step with linkableTitle in
// frontend/src/app/record-name.ts.
func linkTitle(collection campaign.Collection, value map[string]json.RawMessage) string {
	if collection != campaign.Characters || rawString(value["faction"]) == "party" {
		return ""
	}
	return linkName(rawString(value["title"]))
}

// Companions have no visibility of their own: one owned by a hidden character
// or faction is hidden with its owner.
func (hidden hiddenRecords) ownerHidden(companion map[string]json.RawMessage) bool {
	owner := rawString(companion["ownerId"])
	switch rawString(companion["ownerType"]) {
	case "character":
		return hidden.has(campaign.Characters, owner)
	case "faction":
		return hidden.has(campaign.Factions, owner)
	default:
		return false
	}
}

func (hidden hiddenRecords) has(collection campaign.Collection, key string) bool {
	_, found := hidden.keys[collection][key]
	return found
}

// unlink replaces links to hidden records with their own words.
func (hidden hiddenRecords) unlink(text string) string {
	if strings.Contains(text, "[[") {
		text = wikiLink.ReplaceAllStringFunc(text, func(link string) string {
			match := wikiLink.FindStringSubmatch(link)
			if hidden.wikiTarget(match[1], strings.TrimSpace(match[2])) {
				return strings.TrimSpace(match[1])
			}
			return link
		})
	}
	if strings.Contains(text, "](") {
		text = markdownLink.ReplaceAllStringFunc(text, func(link string) string {
			match := markdownLink.FindStringSubmatch(link)
			if hidden.addressTarget(match[2]) {
				return match[1]
			}
			return link
		})
	}
	return text
}

func (hidden hiddenRecords) wikiTarget(label, hint string) bool {
	scope, key, exact := strings.Cut(hint, ":")
	scope = linkName(scope)
	name := linkName(label)
	found := false
	for _, page := range linkPages {
		if scope != "" && !contains(page.names, scope) {
			continue
		}
		if exact {
			return scope != "" && hidden.has(page.collection, strings.TrimSpace(key))
		}
		if _, visible := hidden.visibleNames[page.collection][name]; visible {
			return false
		}
		if _, match := hidden.names[page.collection][name]; match {
			found = true
		}
	}
	if found || (scope != "" && !contains(linkPages[0].names, scope)) {
		return found
	}
	if _, visible := hidden.visibleTitles[name]; visible {
		return false
	}
	_, found = hidden.titles[name]
	return found
}

func (hidden hiddenRecords) addressTarget(address string) bool {
	parsed, err := url.Parse(address)
	if err != nil || parsed.Host != "" {
		return false
	}
	parts := strings.Split(strings.TrimPrefix(parsed.EscapedPath(), "/"), "/")
	for index := range parts {
		if parts[index], err = url.PathUnescape(parts[index]); err != nil {
			return false
		}
	}
	if parts[0] == "map" {
		return len(parts) > 2 && parts[1] == "local" && hidden.has(campaign.Locations, parts[2]) ||
			len(parts) > 3 && (hidden.has(campaign.Locations, parts[len(parts)-2]) && parts[len(parts)-3] == "location" ||
				hidden.has(campaign.Events, parts[len(parts)-2]) && parts[len(parts)-3] == "event")
	}
	if len(parts) < 2 {
		return false
	}
	for _, page := range linkPages {
		if page.names[0] == parts[0] {
			return hidden.has(page.collection, parts[1])
		}
	}
	return false
}

// authoredText visits every string a person can write in a record. Identity
// fields and add-on data are not article text.
func authoredText(value map[string]any, visit func(field, text string) string) {
	for field, item := range value {
		switch field {
		case "id", "name", "addons", "lastChange":
			continue
		}
		value[field] = mapStrings(item, func(text string) string { return visit(field, text) })
	}
}

func mapStrings(item any, visit func(string) string) any {
	switch typed := item.(type) {
	case string:
		return visit(typed)
	case []any:
		for index := range typed {
			typed[index] = mapStrings(typed[index], visit)
		}
	case map[string]any:
		for key := range typed {
			typed[key] = mapStrings(typed[key], visit)
		}
	}
	return item
}

// restoreHiddenLinks puts back the links a player save lost because the
// projection showed them as plain words. Lines the player rewrote stay as the
// player wrote them.
func (hidden hiddenRecords) restoreHiddenLinks(incoming, current map[string]any) {
	type fieldLine struct{ field, line string }
	originals := make(map[fieldLine]string)
	authoredText(current, func(field, text string) string {
		for _, line := range strings.Split(text, "\n") {
			if shown := hidden.unlink(line); shown != line {
				originals[fieldLine{field, shown}] = line
			}
		}
		return text
	})
	if len(originals) == 0 {
		return
	}
	authoredText(incoming, func(field, text string) string {
		lines := strings.Split(text, "\n")
		for index, line := range lines {
			if original, found := originals[fieldLine{field, line}]; found {
				lines[index] = original
			}
		}
		return strings.Join(lines, "\n")
	})
}

// linkName matches normalizeIdentity in the browser: names compare without
// accents, case or repeated spaces.
func linkName(value string) string {
	var result strings.Builder
	for _, character := range norm.NFKD.String(value) {
		if !unicode.Is(unicode.M, character) {
			result.WriteRune(unicode.ToLower(character))
		}
	}
	return strings.Join(strings.Fields(result.String()), " ")
}

func rawString(value json.RawMessage) string {
	var text string
	_ = json.Unmarshal(value, &text)
	return text
}

func contains(values []string, wanted string) bool {
	for _, value := range values {
		if value == wanted {
			return true
		}
	}
	return false
}
