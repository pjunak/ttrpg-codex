package sqlite

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"
)

func TestCopyBeforeMigrationKeepsTheDatabaseAsItWas(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	directory := t.TempDir()
	copies := filepath.Join(directory, "copies")
	db, err := Open(ctx, filepath.Join(directory, "codex.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	history := fstest.MapFS{"0001_first.sql": {Data: []byte(`CREATE TABLE notes (body TEXT); INSERT INTO notes VALUES ('before');`)}}
	copyNow := func() string {
		t.Helper()
		path, err := CopyBeforeMigration(ctx, db, history, copies)
		if err != nil {
			t.Fatal(err)
		}
		return path
	}
	migrate := func() {
		t.Helper()
		if _, err := Migrate(ctx, db, history); err != nil {
			t.Fatal(err)
		}
	}
	if path := copyNow(); path != "" {
		t.Fatalf("copied a new database to %s", path)
	}
	migrate()
	if path := copyNow(); path != "" {
		t.Fatalf("copied with nothing pending to %s", path)
	}

	history["0002_second.sql"] = &fstest.MapFile{Data: []byte(`UPDATE notes SET body = 'after';`)}
	path := copyNow()
	// A start that fails after copying makes the same copy again.
	if again := copyNow(); again != path || path != filepath.Join(copies, "codex-migration-0001.db") {
		t.Fatalf("copies %q and %q", path, again)
	}
	migrate()
	saved, err := Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer saved.Close()
	var body string
	var version int
	if err := saved.QueryRow(`SELECT body, (SELECT max(version) FROM schema_migrations) FROM notes`).Scan(&body, &version); err != nil || body != "before" || version != 1 {
		t.Fatalf("copy holds %q at migration %d: %v", body, version, err)
	}
}

func TestCopyBeforeMigrationKeepsTheNewestCopies(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	directory := t.TempDir()
	db, err := Open(ctx, filepath.Join(directory, "codex.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	copies := filepath.Join(directory, "copies")
	if err := os.MkdirAll(copies, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(copies, "notes.txt"), []byte("mine"), 0o600); err != nil {
		t.Fatal(err)
	}
	history := fstest.MapFS{}
	for version := 1; version <= keptMigrationCopies+3; version++ {
		history[fmt.Sprintf("%04d_step_%d.sql", version, version)] = &fstest.MapFile{Data: fmt.Appendf(nil, `CREATE TABLE step_%d (id INTEGER);`, version)}
		if _, err := CopyBeforeMigration(ctx, db, history, copies); err != nil {
			t.Fatal(err)
		}
		if _, err := Migrate(ctx, db, history); err != nil {
			t.Fatal(err)
		}
	}
	entries, err := os.ReadDir(copies)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	want := "[codex-migration-0003.db codex-migration-0004.db codex-migration-0005.db codex-migration-0006.db codex-migration-0007.db notes.txt]"
	if fmt.Sprint(names) != want {
		t.Fatalf("kept %v, want %s", names, want)
	}
}
