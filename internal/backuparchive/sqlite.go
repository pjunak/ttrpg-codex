package backuparchive

import (
	"context"
	"database/sql"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/pjunak/ttrpg-codex/internal/storage/blobstore"
	codexsqlite "github.com/pjunak/ttrpg-codex/internal/storage/sqlite"
)

func createDatabaseImage(ctx context.Context, database *sql.DB, destination string) error {
	if err := codexsqlite.CopyDatabase(ctx, database, destination); err != nil {
		return err
	}
	if err := clearSessions(ctx, destination); err != nil {
		_ = os.Remove(destination)
		return err
	}
	return nil
}

// clearSessions keeps signed-in sessions out of backup images. A restored host
// therefore signs everyone out.
func clearSessions(ctx context.Context, databasePath string) error {
	database, err := codexsqlite.Open(ctx, databasePath)
	if err != nil {
		return fmt.Errorf("open database image: %w", err)
	}
	clearErr := deleteSessions(ctx, database)
	if clearErr == nil {
		_, clearErr = database.ExecContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE)`)
	}
	closeErr := database.Close()
	if clearErr != nil {
		return fmt.Errorf("clear sessions from database image: %w", clearErr)
	}
	if closeErr != nil {
		return fmt.Errorf("close database image: %w", closeErr)
	}
	return nil
}

func deleteSessions(ctx context.Context, database *sql.DB) error {
	_, err := database.ExecContext(ctx, `DELETE FROM host_sessions`)
	return err
}

func validateAndMigrateDatabase(
	ctx context.Context,
	databasePath string,
	migrationFS fs.FS,
) (int, error) {
	database, err := codexsqlite.Open(ctx, databasePath)
	if err != nil {
		return 0, fmt.Errorf("open restored database: %w", err)
	}
	result, migrationErr := codexsqlite.Migrate(ctx, database, migrationFS)
	if migrationErr == nil {
		migrationErr = deleteSessions(ctx, database)
	}
	if migrationErr == nil {
		migrationErr = integrityCheck(ctx, database)
	}
	if migrationErr == nil {
		var blobs *blobstore.Store
		blobs, migrationErr = blobstore.New(
			database,
			filepath.Join(filepath.Dir(databasePath), "blobs"),
			blobstore.Options{},
		)
		if migrationErr == nil {
			migrationErr = blobs.Validate(ctx)
		}
		if migrationErr != nil {
			migrationErr = fmt.Errorf("%w: validate restored blobs: %v", ErrInvalidArchive, migrationErr)
		}
	}
	if migrationErr == nil {
		migrationErr = validatePackageReferences(ctx, database, filepath.Join(filepath.Dir(databasePath), "addons"))
	}
	if migrationErr == nil {
		_, migrationErr = database.ExecContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE)`)
	}
	closeErr := database.Close()
	if migrationErr != nil {
		return 0, migrationErr
	}
	if closeErr != nil {
		return 0, fmt.Errorf("close restored database: %w", closeErr)
	}
	return result.Applied, nil
}

func integrityCheck(ctx context.Context, database *sql.DB) error {
	rows, err := database.QueryContext(ctx, `PRAGMA quick_check`)
	if err != nil {
		return fmt.Errorf("run database quick check: %w", err)
	}
	checked := false
	for rows.Next() {
		var message string
		if err := rows.Scan(&message); err != nil {
			rows.Close()
			return fmt.Errorf("read database quick check: %w", err)
		}
		checked = true
		if message != "ok" {
			rows.Close()
			return fmt.Errorf("%w: sqlite quick check: %s", ErrInvalidArchive, message)
		}
	}
	if err := rows.Close(); err != nil {
		return fmt.Errorf("close database quick check: %w", err)
	}
	if !checked {
		return fmt.Errorf("%w: sqlite quick check returned no result", ErrInvalidArchive)
	}

	foreignKeys, err := database.QueryContext(ctx, `PRAGMA foreign_key_check`)
	if err != nil {
		return fmt.Errorf("run database foreign key check: %w", err)
	}
	violated := foreignKeys.Next()
	iterationErr := foreignKeys.Err()
	closeErr := foreignKeys.Close()
	if iterationErr != nil {
		return fmt.Errorf("read database foreign key check: %w", iterationErr)
	}
	if closeErr != nil {
		return fmt.Errorf("close database foreign key check: %w", closeErr)
	}
	if violated {
		return fmt.Errorf("%w: restored database violates foreign keys", ErrInvalidArchive)
	}
	return nil
}
