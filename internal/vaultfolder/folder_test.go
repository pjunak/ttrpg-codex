package vaultfolder

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func write(t *testing.T, root, name, body string) {
	t.Helper()
	target := filepath.Join(root, filepath.FromSlash(name))
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(target, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestListsNotesAndPicturesWithTheirProperties(t *testing.T) {
	root := t.TempDir()
	write(t, root, "People/Ryn.md", "\ufeff---\r\ntype: character\r\nsite: characters/ryn\r\n---\r\n\r\nText")
	write(t, root, "Empty.md", "---\n---\nText")
	write(t, root, "Plain.md", "No properties\n---\n")
	write(t, root, "Open.md", "---\ntype: never closed\n")
	write(t, root, "Pictures/ryn.PNG", "png")
	write(t, root, "Notes.pdf", "pdf")
	write(t, root, ".obsidian/workspace.md", "settings")
	write(t, root, ".trash/Old.md", "deleted")

	files, err := Folder{Directory: root}.List(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, file := range files {
		got[file.Path] = file.Properties
	}
	want := map[string]string{
		"People/Ryn.md": "type: character\nsite: characters/ryn", "Empty.md": "", "Plain.md": "",
		"Open.md": "", "Pictures/ryn.PNG": "",
	}
	if len(got) != len(want) {
		t.Fatalf("files = %v", got)
	}
	for name, properties := range want {
		if value, ok := got[name]; !ok || value != properties {
			t.Errorf("%s = %q (listed %t), want %q", name, value, ok, properties)
		}
	}
}

func TestReadsOnlyListedFilesInsideTheFolder(t *testing.T) {
	parent := t.TempDir()
	root := filepath.Join(parent, "vault")
	write(t, parent, "outside.md", "secret")
	write(t, root, "Ryn.md", "Text")
	write(t, root, "Notes.pdf", "pdf")
	write(t, root, ".obsidian/workspace.md", "settings")
	write(t, root, "Large.md", strings.Repeat("a", maximumNoteBytes+1))
	folder := Folder{Directory: root}

	if body, err := folder.Read("Ryn.md"); err != nil || string(body) != "Text" {
		t.Fatalf("Read = %q, %v", body, err)
	}
	refused := []string{
		"", ".", "../outside.md", "People/../../outside.md", "/Ryn.md", `..\outside.md`, "./Ryn.md",
		"C:/outside.md", ".obsidian/workspace.md", "Notes.pdf", "Missing.md",
	}
	if os.Symlink(filepath.Join(parent, "outside.md"), filepath.Join(root, "Link.md")) == nil {
		refused = append(refused, "Link.md")
	}
	for _, name := range refused {
		if _, err := folder.Read(name); !errors.Is(err, ErrNotFound) {
			t.Errorf("Read(%q) = %v, want not found", name, err)
		}
	}
	if _, err := folder.Read("Large.md"); !errors.Is(err, ErrTooLarge) {
		t.Errorf("large note = %v", err)
	}
	files, err := folder.List(t.Context())
	if err != nil || len(files) != 1 {
		t.Errorf("List = %v, %v; want only the readable note", files, err)
	}
}

func TestReportsAMissingFolder(t *testing.T) {
	folder := Folder{Directory: filepath.Join(t.TempDir(), "missing")}
	if _, err := folder.List(t.Context()); !errors.Is(err, ErrUnavailable) {
		t.Errorf("List = %v", err)
	}
	if _, err := folder.Read("Ryn.md"); !errors.Is(err, ErrUnavailable) {
		t.Errorf("Read = %v", err)
	}
}
