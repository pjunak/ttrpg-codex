package addonv3

import (
	"bytes"
	"os"
	"strings"
	"testing"

	"github.com/santhosh-tekuri/jsonschema/v6"
)

// The wiki-links schema documents a browser-only contract; this keeps the
// documented requests and responses valid against it.
func TestWikiLinksSchemaAcceptsDocumentedMessages(t *testing.T) {
	source, err := os.ReadFile("wiki-links.schema.json")
	if err != nil {
		t.Fatal(err)
	}
	document, err := jsonschema.UnmarshalJSON(bytes.NewReader(source))
	if err != nil {
		t.Fatal(err)
	}
	compiler := jsonschema.NewCompiler()
	compiler.DefaultDraft(jsonschema.Draft2020)
	const url = "https://junak.eu/ttrpg-codex/contracts/addons/v3/wiki-links.schema.json"
	if err := compiler.AddResource(url, document); err != nil {
		t.Fatal(err)
	}
	schema, err := compiler.Compile(url)
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		message string
		valid   bool
	}{
		{`{"contractVersion":"wiki-links.v1","operation":"resolve","references":[{"label":"Shield","hint":"spell"}]}`, true},
		{`{"contractVersion":"wiki-links.v1","operation":"search","query":"shield","limit":20}`, true},
		{`{"contractVersion":"wiki-links.v1","operation":"preview","reference":{"label":"Shield","hint":"spell:shield"}}`, true},
		{`{"contractVersion":"wiki-links.v1","matches":[{"index":0,"target":{"route":"library.route","query":[["kind","spell"],["id","shield"]]}}]}`, true},
		{`{"contractVersion":"wiki-links.v1"}`, true},
		{`{"contractVersion":"wiki-links.v1","preview":{"title":"Shield","kind":"Spell","subtitle":"Level 1 Abjuration",
			"badges":[{"label":"Ritual","tone":"accent"}],"tiles":[{"label":"Range","value":"Self","note":"reaction"}],
			"scores":[{"label":"STR","value":"+2","note":"15"}],"pairs":[{"label":"Material","value":"none"}],
			"steps":[{"label":"1","value":"Rage"}],"body":"**Hit.** 1d8\n\nMore.","more":true,"footnote":"Cost: 50 GP"}}`, true},
		{`{"contractVersion":"wiki-links.v1","preview":{"kind":"Spell"}}`, false},
		{`{"contractVersion":"wiki-links.v1","preview":{"title":"Shield","html":"<b>x</b>"}}`, false},
		{`{"contractVersion":"wiki-links.v1","preview":{"title":"Shield","badges":[{"label":"Rare","tone":"gold"}]}}`, false},
		{`{"contractVersion":"wiki-links.v1","preview":{"title":"Line\nbreak"}}`, false},
		{`{"contractVersion":"wiki-links.v1","operation":"preview","reference":{"label":"Shield","hint":"spell"},"article":"x"}`, false},
	} {
		instance, err := jsonschema.UnmarshalJSON(strings.NewReader(test.message))
		if err != nil {
			t.Fatal(err)
		}
		if err := schema.Validate(instance); (err == nil) != test.valid {
			t.Errorf("valid = %v, want %v for %s: %v", err == nil, test.valid, test.message, err)
		}
	}
}
