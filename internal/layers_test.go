package internal_test

import (
	"go/parser"
	"go/token"
	"io/fs"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

const module = "github.com/pjunak/ttrpg-codex/"

// dataContracts describe the data add-ons declare; storing and serving that
// data needs the description, never the add-on runtime.
var dataContracts = []string{"internal/addons/datacontract", "internal/addons/datalifecycle"}

// layers lists, from the public contracts inwards to the edges, which host
// packages each part may import. The first matching directory applies.
var layers = []struct {
	directory string
	allowed   []string
}{
	{"contracts", nil},
	{"sdk", []string{"contracts", "sdk", "internal/ctxio"}},
	{"internal/ctxio", nil},
	{"internal/domain", []string{"internal/domain"}},
	{"internal/events", nil},
	{"internal/storage", append([]string{
		"contracts", "internal/auth", "internal/ctxio", "internal/domain", "internal/events", "internal/storage",
	}, dataContracts...)},
	{"internal/application", append([]string{
		"contracts", "sdk", "internal/application", "internal/ctxio", "internal/domain", "internal/events", "internal/storage",
	}, dataContracts...)},
	{"internal/transport", []string{"contracts", "sdk", "internal"}},
	{"internal", []string{
		"contracts", "sdk", "internal/addons", "internal/application", "internal/auth", "internal/backuparchive",
		"internal/backupbundle", "internal/ctxio", "internal/domain", "internal/events", "internal/maintenance",
		"internal/storage", "internal/vaultfolder", "internal/version",
	}},
}

func TestPackagesImportOnlyInnerLayers(t *testing.T) {
	t.Parallel()
	checked := 0
	for _, root := range []string{"contracts", "sdk", "internal"} {
		err := filepath.WalkDir(filepath.Join("..", root), func(filename string, entry fs.DirEntry, err error) error {
			if err != nil || entry.IsDir() || !strings.HasSuffix(filename, ".go") || strings.HasSuffix(filename, "_test.go") {
				return err
			}
			file, err := parser.ParseFile(token.NewFileSet(), filename, nil, parser.ImportsOnly)
			if err != nil {
				return err
			}
			directory := path.Dir(strings.TrimPrefix(filepath.ToSlash(filename), "../"))
			checked++
			for _, spec := range file.Imports {
				imported, err := strconv.Unquote(spec.Path.Value)
				if err != nil {
					return err
				}
				if target, ours := strings.CutPrefix(imported, module); ours && !mayImport(directory, target) {
					t.Errorf("%s must not import %s", directory, target)
				}
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if checked < 50 {
		t.Fatalf("checked only %d files", checked)
	}
}

func mayImport(directory, target string) bool {
	for _, layer := range layers {
		if within(directory, layer.directory) {
			for _, allowed := range layer.allowed {
				if within(target, allowed) {
					return true
				}
			}
			return false
		}
	}
	return false
}

func within(directory, parent string) bool {
	return directory == parent || strings.HasPrefix(directory, parent+"/")
}
