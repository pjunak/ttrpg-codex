package campaignstore

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
)

// MaximumVersions is how many versions of one record the history keeps.
const MaximumVersions = 50

const versionColumns = `collection_name, record_key, revision, deleted, body_json,
	visibility, role, commit_id, occurred_at`

// writeHistory stores the version a mutation left behind. A record whose
// current version is not in the history yet (it is older than the history, or
// a migration or recovery wrote it) has that one stored first, so the first
// change can be undone too.
func writeHistory(ctx context.Context, tx *sql.Tx, before *Record, after campaign.Version) error {
	if before != nil {
		if err := insertVersion(ctx, tx, campaign.Version{
			Collection: before.Collection, Key: before.Key, Revision: before.Revision,
			Value: before.Value, Visibility: before.Visibility, At: before.UpdatedAt,
		}); err != nil {
			return err
		}
	}
	if err := insertVersion(ctx, tx, after); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		DELETE FROM campaign_record_history
		WHERE collection_name = @collection AND record_key = @key AND revision <= COALESCE((
			SELECT revision FROM campaign_record_history
			WHERE collection_name = @collection AND record_key = @key
			ORDER BY revision DESC LIMIT 1 OFFSET @keep), 0)`,
		sql.Named("collection", after.Collection), sql.Named("key", after.Key), sql.Named("keep", MaximumVersions),
	); err != nil {
		return fmt.Errorf("trim campaign record history: %w", err)
	}
	return nil
}

func insertVersion(ctx context.Context, tx *sql.Tx, version campaign.Version) error {
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO campaign_record_history(`+versionColumns+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(collection_name, record_key, revision) DO NOTHING`,
		version.Collection, version.Key, version.Revision, version.Deleted, string(version.Value),
		version.Visibility, version.Role, version.CommitID, version.At.UTC().Format(time.RFC3339Nano),
	); err != nil {
		return fmt.Errorf("record campaign record version: %w", err)
	}
	return nil
}

// Versions lists the stored versions of one record, newest first.
func (store *Store) Versions(
	ctx context.Context, collection campaign.Collection, key string,
) ([]campaign.Version, error) {
	return store.versions(ctx, `
		SELECT `+versionColumns+` FROM campaign_record_history
		WHERE collection_name = ? AND record_key = ?
		ORDER BY revision DESC`, collection, key)
}

// Version reads one stored version.
func (store *Store) Version(
	ctx context.Context, collection campaign.Collection, key string, revision int64,
) (campaign.Version, error) {
	version, err := scanVersion(store.db.QueryRowContext(ctx, `
		SELECT `+versionColumns+` FROM campaign_record_history
		WHERE collection_name = ? AND record_key = ? AND revision = ?`, collection, key, revision))
	if errors.Is(err, sql.ErrNoRows) {
		return campaign.Version{}, ErrNotFound
	}
	return version, err
}

// CommitVersions lists the versions one commit left behind.
func (store *Store) CommitVersions(ctx context.Context, commitID int64) ([]campaign.Version, error) {
	return store.versions(ctx, `
		SELECT `+versionColumns+` FROM campaign_record_history
		WHERE commit_id = ? AND commit_id > 0
		ORDER BY collection_name, record_key`, commitID)
}

// Deletions lists the deletions of records that are still deleted, newest first.
func (store *Store) Deletions(ctx context.Context) ([]campaign.Version, error) {
	return store.versions(ctx, `
		SELECT `+versionColumns+` FROM campaign_record_history
		WHERE deleted = 1 AND (collection_name, record_key, revision) IN (
			SELECT collection_name, record_key, revision FROM campaign_record_versions WHERE deleted = 1)
		ORDER BY occurred_at DESC, collection_name, record_key`)
}

func (store *Store) versions(ctx context.Context, query string, arguments ...any) ([]campaign.Version, error) {
	rows, err := store.db.QueryContext(ctx, query, arguments...)
	if err != nil {
		return nil, fmt.Errorf("read campaign record history: %w", err)
	}
	defer rows.Close()
	result := []campaign.Version{}
	for rows.Next() {
		version, err := scanVersion(rows)
		if err != nil {
			return nil, err
		}
		result = append(result, version)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read campaign record history: %w", err)
	}
	return result, nil
}

func scanVersion(scanner recordScanner) (campaign.Version, error) {
	var version campaign.Version
	var value, at string
	if err := scanner.Scan(&version.Collection, &version.Key, &version.Revision, &version.Deleted, &value,
		&version.Visibility, &version.Role, &version.CommitID, &at); err != nil {
		return campaign.Version{}, err
	}
	occurredAt, err := time.Parse(time.RFC3339Nano, at)
	if err != nil {
		return campaign.Version{}, ErrStorageInvariant
	}
	version.Value, version.At = json.RawMessage(value), occurredAt
	return version, nil
}
