package backupbundle

import (
	"context"
	"os"
	"path/filepath"

	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/migrations"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/recoverystore"
)

// firstMigration split recovery points into parts; no bundle is older.
const firstMigration = 29

// convertImages brings the parts of a bundle from an older host to this host's
// data format. It stores them in a temporary database with that host's schema
// and applies the migrations this host has had since, so an imported point
// changes exactly as a point kept here did.
func convertImages(ctx context.Context, manifest Manifest, images []string) error {
	directory, err := os.MkdirTemp("", "codex-backup-convert-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(directory)
	db, err := sqlite.Open(ctx, filepath.Join(directory, "codex.db"))
	if err != nil {
		return err
	}
	defer db.Close()
	if _, err := sqlite.MigrateThrough(ctx, db, migrations.FS, int(manifest.Migration)); err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for index, part := range manifest.Parts {
		if err := recoverystore.InsertImported(ctx, tx, part.scope(), part.CreatedAt, images[index]); err != nil {
			return err
		}
		if part.Scope != "campaign" {
			continue
		}
		// Migrations look up linked entries among the records.
		if _, err := tx.ExecContext(ctx, `INSERT INTO campaign_records(collection_name, record_key, position, body_json, visibility, revision, created_at, updated_at)
			SELECT value ->> 'collection_name', value ->> 'record_key', value ->> 'position', value ->> 'body_json', value ->> 'visibility', 1, value ->> 'created_at', value ->> 'created_at'
			FROM json_each(?, '$.records')`, images[index]); err != nil {
			return invalid("%s records: %v", part.Path, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if _, err := sqlite.Migrate(ctx, db, migrations.FS); err != nil {
		if ctx.Err() != nil {
			return err
		}
		return invalid("cannot be converted from migration %d: %v", manifest.Migration, err)
	}
	for index, part := range manifest.Parts {
		if err := db.QueryRowContext(ctx, `SELECT image_json FROM recovery_points WHERE scope = ? AND addon_id = ?`,
			part.Scope, part.AddonID).Scan(&images[index]); err != nil {
			return err
		}
	}
	return nil
}
