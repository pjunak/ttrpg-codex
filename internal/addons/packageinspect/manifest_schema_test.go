package packageinspect

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/pjunak/ttrpg-codex/contracts/addons/v3"
)

// The manifest schema decides what a package may declare and Manifest decides
// what the host reads. A property only one of them knows would be dropped
// without a word.
func TestManifestMatchesItsSchema(t *testing.T) {
	var schema map[string]any
	if err := json.Unmarshal(addonv3.ManifestSchema(), &schema); err != nil {
		t.Fatal(err)
	}
	// Notes for people and other tools, which the host does not use.
	unread := map[string]bool{"$schema": true, "license": true, "homepage": true, "extensions": true}
	definitions, _ := schema["$defs"].(map[string]any)

	var declared func(node map[string]any, into map[string]map[string]any)
	declared = func(node map[string]any, into map[string]map[string]any) {
		if reference, ok := node["$ref"].(string); ok {
			target, ok := definitions[strings.TrimPrefix(reference, "#/$defs/")].(map[string]any)
			if !ok {
				t.Fatalf("unresolved schema reference %s", reference)
			}
			declared(target, into)
		}
		for _, keyword := range []string{"allOf", "anyOf", "oneOf"} {
			branches, _ := node[keyword].([]any)
			for _, branch := range branches {
				if value, ok := branch.(map[string]any); ok {
					declared(value, into)
				}
			}
		}
		properties, _ := node["properties"].(map[string]any)
		for name, value := range properties {
			property, _ := value.(map[string]any)
			if known, exists := into[name]; !exists || len(known) < len(property) {
				into[name] = property
			}
		}
	}
	var items func(node map[string]any) map[string]any
	items = func(node map[string]any) map[string]any {
		if reference, ok := node["$ref"].(string); ok {
			target, _ := definitions[strings.TrimPrefix(reference, "#/$defs/")].(map[string]any)
			return items(target)
		}
		value, _ := node["items"].(map[string]any)
		return value
	}
	compared := 0
	var compare func(path string, node map[string]any, kind reflect.Type)
	compare = func(path string, node map[string]any, kind reflect.Type) {
		for kind.Kind() == reflect.Pointer {
			kind = kind.Elem()
		}
		if kind.Kind() == reflect.Slice {
			compare(path+"[]", items(node), kind.Elem())
			return
		}
		if kind.Kind() != reflect.Struct {
			return
		}
		compared++
		properties := map[string]map[string]any{}
		declared(node, properties)
		fields := map[string]reflect.Type{}
		for index := range kind.NumField() {
			field := kind.Field(index)
			name, _, _ := strings.Cut(field.Tag.Get("json"), ",")
			fields[name] = field.Type
		}
		for name := range properties {
			if _, read := fields[name]; !read && !(path == "manifest" && unread[name]) {
				t.Errorf("%s.%s is in the schema but the host does not read it", path, name)
			}
		}
		for name, field := range fields {
			if property, exists := properties[name]; exists {
				compare(path+"."+name, property, field)
			} else {
				t.Errorf("%s.%s is read by the host but not in the schema", path, name)
			}
		}
	}
	compare("manifest", schema, reflect.TypeFor[Manifest]())
	if compared < 19 {
		t.Fatalf("only %d manifest objects were compared", compared)
	}
}
