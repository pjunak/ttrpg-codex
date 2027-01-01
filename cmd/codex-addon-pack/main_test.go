package main

import (
	"archive/zip"
	"bytes"
	"context"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const dataOnly = `{
  "packageFormat": 1, "id": "notes-addon", "name": "Notes", "version": "1.2.0",
  "compatibility": { "host": ">=2.0.0 <3.0.0", "addonApi": "^3.0.0" },
  "capabilities": { "required": [], "optional": [] }, "permissions": []
}`

func write(t *testing.T, root, name, body string) {
	t.Helper()
	path := filepath.Join(root, name)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestPacksTheSameArchiveTwice(t *testing.T) {
	root := t.TempDir()
	write(t, root, "addon.json", dataOnly)
	write(t, root, "data/b.json", "{}")
	write(t, root, "data/nested/a.json", "{}")
	write(t, root, "private.txt", "left out")
	var archives [2][]byte
	for index := range archives {
		var stdout, stderr bytes.Buffer
		if code := run(context.Background(), []string{"-root", root, "data"}, &stdout, &stderr); code != 0 {
			t.Fatalf("exit %d: %s", code, stderr.String())
		}
		if stdout.String() != "dist/notes-addon-1.2.0.zip\n" {
			t.Fatalf("printed %q", stdout.String())
		}
		body, err := os.ReadFile(filepath.Join(root, "dist", "notes-addon-1.2.0.zip"))
		if err != nil {
			t.Fatal(err)
		}
		archives[index] = body
	}
	if !bytes.Equal(archives[0], archives[1]) {
		t.Fatal("the same files gave different archives")
	}
	reader, err := zip.NewReader(bytes.NewReader(archives[0]), int64(len(archives[0])))
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, file := range reader.File {
		names = append(names, file.Name)
	}
	if got := strings.Join(names, " "); got != "addon.json checksums.json data/b.json data/nested/a.json" {
		t.Fatalf("packed %s", got)
	}
}

func TestBuildsTheWorkerForEveryPlatform(t *testing.T) {
	root := t.TempDir()
	write(t, root, "go.mod", "module example.test/notes\n\ngo 1.24\n")
	write(t, root, "cmd/worker/main.go", "package main\n\nfunc main() {}\n")
	write(t, root, "addon.json", strings.Replace(strings.Replace(dataOnly,
		`"addonApi": "^3.0.0" }`, `"addonApi": "^3.0.0", "workerProtocol": "^1.0.0" },
  "runtime": { "worker": { "type": "native", "protocol": "^1.0.0", "entrypoints": {
    "windows-amd64": "worker/windows-amd64/notes.exe", "linux-amd64": "worker/linux-amd64/notes" } } }`, 1), "\n\n", "\n", 1))
	write(t, root, "README.md", "Notes")
	// A caller's module file must not reach the worker's build.
	t.Setenv("GOFLAGS", "-modfile=missing.mod")
	archive, err := pack(context.Background(), root, "./cmd/worker", []string{"README.md"}, io.Discard)
	if err != nil {
		t.Fatal(err)
	}
	reader, err := zip.OpenReader(filepath.Join(root, archive))
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	modes := map[string]string{}
	for _, file := range reader.File {
		modes[file.Name] = file.Mode().String()
	}
	if modes["worker/windows-amd64/notes.exe"] != "-rw-r--r--" || modes["worker/linux-amd64/notes"] != "-rwxr-xr-x" {
		t.Fatalf("worker files: %v", modes)
	}
}

func TestRefusesWhatTheHostWouldRefuse(t *testing.T) {
	for name, files := range map[string]map[string]string{
		"invalid manifest": {"addon.json": strings.Replace(dataOnly, `"permissions": []`, `"permissions": [], "extra": 1`, 1)},
		"invalid id":       {"addon.json": strings.Replace(dataOnly, "notes-addon", "../notes", 1)},
		"no manifest":      {},
	} {
		t.Run(name, func(t *testing.T) {
			root := t.TempDir()
			write(t, root, "README.md", "Notes")
			for file, body := range files {
				write(t, root, file, body)
			}
			if _, err := pack(context.Background(), root, "./cmd/worker", []string{"README.md"}, io.Discard); err == nil {
				t.Fatal("packed")
			}
		})
	}
	root := t.TempDir()
	write(t, root, "addon.json", dataOnly)
	if _, err := pack(context.Background(), root, "./cmd/worker", []string{"../elsewhere"}, io.Discard); err == nil {
		t.Fatal("packed a file outside the add-on")
	}
}
