package sqlite

import (
	"context"
	"database/sql"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"

	moderncsqlite "modernc.org/sqlite"
)

// keptMigrationCopies is how many database copies CopyBeforeMigration keeps.
const keptMigrationCopies = 5

var migrationCopyPattern = regexp.MustCompile(`^codex-migration-\d{4}\.db$`)

type onlineBackuper interface {
	NewBackup(string) (*moderncsqlite.Backup, error)
}

// CopyDatabase writes one committed image of the open database, including its
// WAL, to destination and replaces what is there.
func CopyDatabase(ctx context.Context, database *sql.DB, destination string) error {
	if database == nil {
		return fmt.Errorf("database is required")
	}
	if err := os.Remove(destination); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("prepare database image: %w", err)
	}
	connection, err := database.Conn(ctx)
	if err != nil {
		return fmt.Errorf("reserve database backup connection: %w", err)
	}
	defer connection.Close()
	err = connection.Raw(func(driverConnection any) error {
		backuper, ok := driverConnection.(onlineBackuper)
		if !ok {
			return fmt.Errorf("sqlite driver does not expose online backup")
		}
		backup, err := backuper.NewBackup(destination)
		if err != nil {
			return err
		}
		finished := false
		defer func() {
			if !finished {
				_ = backup.Finish()
			}
		}()
		for {
			if err := ctx.Err(); err != nil {
				return err
			}
			more, err := backup.Step(256)
			if err != nil {
				return err
			}
			if !more {
				break
			}
		}
		if err := backup.Finish(); err != nil {
			return err
		}
		finished = true
		return nil
	})
	if err != nil {
		_ = os.Remove(destination)
		return fmt.Errorf("create online database image: %w", err)
	}
	return nil
}

// CopyBeforeMigration copies a database that pending migrations are about to
// change into directory and returns the copy's path, or "" when nothing is
// pending or the database is new. A copy is named after the newest migration
// it has, so a start that keeps failing replaces its own copy instead of
// pushing older ones out.
func CopyBeforeMigration(ctx context.Context, db *sql.DB, migrationFS fs.FS, directory string) (string, error) {
	migrations, err := loadMigrations(migrationFS)
	if err != nil {
		return "", err
	}
	var known bool
	if err := db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'schema_migrations')`).Scan(&known); err != nil {
		return "", fmt.Errorf("find schema_migrations: %w", err)
	}
	if !known {
		return "", nil
	}
	applied, err := readAppliedMigrations(ctx, db)
	if err != nil {
		return "", err
	}
	newest, pending := 0, false
	for version := range applied {
		newest = max(newest, version)
	}
	for _, item := range migrations {
		if _, ok := applied[item.version]; !ok {
			pending = true
		}
	}
	if newest == 0 || !pending {
		return "", nil
	}
	if err := os.MkdirAll(directory, 0o700); err != nil {
		return "", fmt.Errorf("create database copy directory: %w", err)
	}
	destination := filepath.Join(directory, fmt.Sprintf("codex-migration-%04d.db", newest))
	next := destination + ".next"
	if err := CopyDatabase(ctx, db, next); err != nil {
		return "", err
	}
	if err := syncFile(next); err != nil {
		return "", fmt.Errorf("finish database copy: %w", err)
	}
	if err := os.Rename(next, destination); err != nil {
		return "", fmt.Errorf("publish database copy: %w", err)
	}
	return destination, removeOldCopies(directory)
}

func syncFile(path string) error {
	file, err := os.OpenFile(path, os.O_RDWR, 0)
	if err != nil {
		return err
	}
	if err := file.Sync(); err != nil {
		file.Close()
		return err
	}
	return file.Close()
}

func removeOldCopies(directory string) error {
	entries, err := os.ReadDir(directory)
	if err != nil {
		return fmt.Errorf("list database copies: %w", err)
	}
	var copies []string
	for _, entry := range entries {
		if migrationCopyPattern.MatchString(entry.Name()) {
			copies = append(copies, entry.Name())
		}
	}
	sort.Strings(copies)
	for _, name := range copies[:max(0, len(copies)-keptMigrationCopies)] {
		if err := os.Remove(filepath.Join(directory, name)); err != nil {
			return fmt.Errorf("remove old database copy: %w", err)
		}
	}
	return nil
}
