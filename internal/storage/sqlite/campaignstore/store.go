package campaignstore

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"time"

	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
	"github.com/pjunak/ttrpg-codex/internal/events"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/unitofwork"
)

const MaximumMutations = 500

var (
	ErrInvalidConfig    = errors.New("invalid campaign store configuration")
	ErrStorageInvariant = errors.New("campaign storage invariant failed")
)

var (
	ErrInvalidTransaction = campaign.ErrInvalidTransaction
	ErrConflict           = campaign.ErrConflict
	ErrNotFound           = campaign.ErrNotFound
)

type EventJournal interface {
	Append(context.Context, *sql.Tx, events.Publication) (events.Event, error)
	NotifyCommitted(events.Event)
}

type Config struct {
	// BeforeWrite runs before the transaction's first change with the add-on ID
	// whose data it changes, or "" for the campaign.
	BeforeWrite func(context.Context, *sql.Tx, string) error
	DB          *sql.DB
	Events      EventJournal
	Now         func() time.Time
}

type Store struct {
	beforeWrite func(context.Context, *sql.Tx, string) error
	db          *sql.DB
	events      EventJournal
	now         func() time.Time
}

type OperationKind = campaign.OperationKind
type Mutation = campaign.Mutation
type Transaction = campaign.Transaction
type MutationResult = campaign.MutationResult
type Commit = campaign.Commit
type Record = campaign.Record
type RecordState = campaign.RecordState
type CollectionState = campaign.CollectionState
type Snapshot = campaign.Snapshot
type ConflictError = campaign.ConflictError

const (
	Put    = campaign.Put
	Delete = campaign.Delete
)

type preparedMutation struct {
	Mutation
	value      json.RawMessage
	visibility campaign.Visibility
}

type collectionChange struct {
	count       int
	publicCount int
}

func New(config Config) (*Store, error) {
	if config.DB == nil || config.Events == nil {
		return nil, fmt.Errorf("%w: database and event journal are required", ErrInvalidConfig)
	}
	if config.Now == nil {
		config.Now = time.Now
	}
	store := &Store{db: config.DB, events: config.Events, now: config.Now, beforeWrite: config.BeforeWrite}
	if err := store.verifySchema(context.Background()); err != nil {
		return nil, err
	}
	return store, nil
}

func (store *Store) Get(
	ctx context.Context,
	collection campaign.Collection,
	key string,
) (Record, error) {
	descriptor, ok := campaign.Describe(collection)
	if !ok {
		return Record{}, campaign.ErrInvalidCollection
	}
	if err := campaign.ValidateKey(descriptor, key); err != nil {
		return Record{}, err
	}
	record, found, err := readRecord(ctx, store.db, collection, key)
	if err != nil {
		return Record{}, err
	}
	if !found {
		return Record{}, ErrNotFound
	}
	return record, nil
}

func (store *Store) State(
	ctx context.Context,
	collection campaign.Collection,
	key string,
) (RecordState, error) {
	descriptor, ok := campaign.Describe(collection)
	if !ok {
		return RecordState{}, campaign.ErrInvalidCollection
	}
	if err := campaign.ValidateKey(descriptor, key); err != nil {
		return RecordState{}, err
	}
	version, err := readRecordVersion(ctx, store.db, collection, key)
	if err != nil {
		return RecordState{}, err
	}
	return RecordState{Revision: version.Revision, Exists: version.Known && !version.Deleted}, nil
}

func (store *Store) List(
	ctx context.Context,
	collection campaign.Collection,
	includeDM bool,
) ([]Record, error) {
	return listRecords(ctx, store.db, collection, includeDM)
}

func listRecords(
	ctx context.Context,
	reader recordRowsQuery,
	collection campaign.Collection,
	includeDM bool,
) ([]Record, error) {
	if _, ok := campaign.Describe(collection); !ok {
		return nil, campaign.ErrInvalidCollection
	}
	query := `
		SELECT collection_name, record_key, position, body_json, visibility,
		       revision, created_at, updated_at
		FROM campaign_records
		WHERE collection_name = ?`
	arguments := []any{collection}
	if !includeDM {
		query += ` AND visibility = 'public'`
	}
	query += ` ORDER BY position, record_key`
	rows, err := reader.QueryContext(ctx, query, arguments...)
	if err != nil {
		return nil, fmt.Errorf("list campaign records: %w", err)
	}
	defer rows.Close()
	result := make([]Record, 0)
	for rows.Next() {
		record, err := scanRecord(rows)
		if err != nil {
			return nil, err
		}
		result = append(result, record)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate campaign records: %w", err)
	}
	return result, nil
}

func (store *Store) Snapshot(ctx context.Context, includeDM bool) (Snapshot, error) {
	transaction, err := store.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return Snapshot{}, fmt.Errorf("begin campaign snapshot: %w", err)
	}
	defer transaction.Rollback()

	states, err := collectionStates(ctx, transaction)
	if err != nil {
		return Snapshot{}, err
	}
	result := Snapshot{States: states, Records: make([]Record, 0)}
	for _, state := range states {
		if !state.Materialized {
			continue
		}
		records, err := listRecords(ctx, transaction, state.Collection, includeDM)
		if err != nil {
			return Snapshot{}, err
		}
		result.Records = append(result.Records, records...)
	}
	if err := transaction.Commit(); err != nil {
		return Snapshot{}, fmt.Errorf("commit campaign snapshot: %w", err)
	}
	return result, nil
}

func (store *Store) Transact(ctx context.Context, input Transaction) (Commit, error) {
	prepared, err := prepareTransaction(input)
	if err != nil {
		return Commit{}, err
	}
	transaction, cleanup, err := unitofwork.Begin(ctx, store.db)
	if err != nil {
		return Commit{}, fmt.Errorf("begin campaign transaction: %w", err)
	}
	defer cleanup()
	if store.beforeWrite != nil {
		if err := store.beforeWrite(ctx, transaction, ""); err != nil {
			return Commit{}, err
		}
	}

	occurredAt := store.now().UTC()
	results := make([]MutationResult, 0, len(prepared))
	changes := make(map[campaign.Collection]*collectionChange)
	replaced := make([]*Record, len(prepared))
	for index, mutation := range prepared {
		result, previous, err := applyMutation(ctx, transaction, mutation, occurredAt)
		if err != nil {
			return Commit{}, err
		}
		replaced[index] = previous
		change := changes[mutation.Collection]
		if change == nil {
			change = &collectionChange{}
			changes[mutation.Collection] = change
		}
		change.count++
		if result.Visibility == campaign.VisibilityPublic ||
			previous != nil && previous.Visibility == campaign.VisibilityPublic {
			change.publicCount++
		}
		results = append(results, result)
	}

	commitID, err := recordCommit(ctx, transaction, input.ActorID, occurredAt, prepared, results)
	if err != nil {
		return Commit{}, err
	}
	for index, mutation := range prepared {
		version := campaign.Version{
			Collection: mutation.Collection, Key: mutation.Key, Revision: results[index].AfterRevision,
			Deleted: mutation.Kind == Delete, Value: mutation.value, Visibility: results[index].Visibility,
			Role: input.Role, CommitID: commitID, At: occurredAt,
		}
		if version.Deleted {
			version.Value = replaced[index].Value
		}
		if err := writeHistory(ctx, transaction, replaced[index], version); err != nil {
			return Commit{}, err
		}
	}
	collectionRevisions, committedEvents, err := store.advanceCollections(ctx, transaction, commitID, changes, occurredAt)
	if err != nil {
		return Commit{}, err
	}
	if err := unitofwork.Commit(ctx, transaction, func() {
		for _, event := range committedEvents {
			store.events.NotifyCommitted(event)
		}
	}); err != nil {
		return Commit{}, fmt.Errorf("commit campaign transaction: %w", err)
	}
	return Commit{
		ID:                  commitID,
		OccurredAt:          occurredAt,
		Results:             results,
		CollectionRevisions: collectionRevisions,
	}, nil
}

// applyMutation writes one record and its version, and returns the record it
// replaced, if any.
func applyMutation(
	ctx context.Context,
	transaction *sql.Tx,
	mutation preparedMutation,
	occurredAt time.Time,
) (MutationResult, *Record, error) {
	current, found, err := readRecord(ctx, transaction, mutation.Collection, mutation.Key)
	if err != nil {
		return MutationResult{}, nil, err
	}
	version, err := readRecordVersion(
		ctx,
		transaction,
		mutation.Collection,
		mutation.Key,
	)
	if err != nil {
		return MutationResult{}, nil, err
	}
	if !version.Agrees(found, current.Revision) {
		return MutationResult{}, nil, fmt.Errorf(
			"%w: record and revision state disagree for %s:%s",
			ErrStorageInvariant,
			mutation.Collection,
			mutation.Key,
		)
	}
	if mutation.ExpectedRevision != version.Revision {
		return MutationResult{}, nil, &ConflictError{
			Collection: mutation.Collection,
			Key:        mutation.Key,
			Expected:   mutation.ExpectedRevision,
			Actual:     version.Revision,
		}
	}

	var previous *Record
	if found {
		previous = &current
	}
	visibility := mutation.visibility
	afterRevision := version.Revision + 1
	if mutation.Kind == Put {
		position := current.Position
		createdAt := current.CreatedAt
		if !found {
			position, err = nextPosition(ctx, transaction, mutation.Collection)
			if err != nil {
				return MutationResult{}, nil, err
			}
			createdAt = occurredAt
		}
		if _, err := transaction.ExecContext(ctx, `
			INSERT INTO campaign_records(
				collection_name, record_key, position, body_json, visibility,
				revision, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(collection_name, record_key) DO UPDATE SET
				body_json = excluded.body_json,
				visibility = excluded.visibility,
				revision = excluded.revision,
				updated_at = excluded.updated_at`,
			mutation.Collection,
			mutation.Key,
			position,
			string(mutation.value),
			visibility,
			afterRevision,
			createdAt.Format(time.RFC3339Nano),
			occurredAt.Format(time.RFC3339Nano),
		); err != nil {
			return MutationResult{}, nil, fmt.Errorf("put campaign record: %w", err)
		}
	} else {
		if !found {
			return MutationResult{}, nil, ErrNotFound
		}
		visibility = current.Visibility
		result, err := transaction.ExecContext(ctx, `
			DELETE FROM campaign_records
			WHERE collection_name = ? AND record_key = ?`,
			mutation.Collection,
			mutation.Key,
		)
		if err != nil {
			return MutationResult{}, nil, fmt.Errorf("delete campaign record: %w", err)
		}
		rows, err := result.RowsAffected()
		if err != nil {
			return MutationResult{}, nil, fmt.Errorf("read deleted campaign row count: %w", err)
		}
		if rows != 1 {
			return MutationResult{}, nil, fmt.Errorf("%w: delete affected %d rows", ErrStorageInvariant, rows)
		}
	}
	deletedValue := 0
	if mutation.Kind == Delete {
		deletedValue = 1
	}
	if _, err := transaction.ExecContext(ctx, `
		INSERT INTO campaign_record_versions(
			collection_name, record_key, revision, deleted, updated_at
		) VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(collection_name, record_key) DO UPDATE SET
			revision = excluded.revision,
			deleted = excluded.deleted,
			updated_at = excluded.updated_at`,
		mutation.Collection,
		mutation.Key,
		afterRevision,
		deletedValue,
		occurredAt.Format(time.RFC3339Nano),
	); err != nil {
		return MutationResult{}, nil, fmt.Errorf("advance campaign record revision: %w", err)
	}
	return MutationResult{
		Collection:     mutation.Collection,
		Key:            mutation.Key,
		BeforeRevision: version.Revision,
		AfterRevision:  afterRevision,
		Deleted:        mutation.Kind == Delete,
		Visibility:     visibility,
	}, previous, nil
}

// advanceCollections raises the revision of every changed collection and
// records its change event.
func (store *Store) advanceCollections(
	ctx context.Context,
	transaction *sql.Tx,
	commitID int64,
	changes map[campaign.Collection]*collectionChange,
	occurredAt time.Time,
) (map[campaign.Collection]int64, []events.Event, error) {
	collectionRevisions := make(map[campaign.Collection]int64, len(changes))
	committedEvents := make([]events.Event, 0, len(changes))
	collections := make([]campaign.Collection, 0, len(changes))
	for collection := range changes {
		collections = append(collections, collection)
	}
	sort.Slice(collections, func(left, right int) bool { return collections[left] < collections[right] })
	for _, collection := range collections {
		var revision int64
		if err := transaction.QueryRowContext(ctx, `
			UPDATE campaign_collections
			SET materialized = 1, revision = revision + 1, updated_at = ?
			WHERE name = ?
			RETURNING revision`,
			occurredAt.Format(time.RFC3339Nano),
			collection,
		).Scan(&revision); err != nil {
			return nil, nil, fmt.Errorf("advance campaign collection revision: %w", err)
		}
		collectionRevisions[collection] = revision
		audience := events.AudienceDM
		visibleCount := changes[collection].count
		if changes[collection].publicCount > 0 {
			audience = events.AudiencePublic
			visibleCount = changes[collection].publicCount
		}
		event, err := store.events.Append(ctx, transaction, events.Publication{
			Audience:   audience,
			Topic:      "campaign-data-changed",
			ResourceID: string(collection),
			Revision:   strconv.FormatInt(revision, 10),
			Metadata: map[string]any{
				"commitId": commitID,
				"records":  visibleCount,
			},
		})
		if err != nil {
			return nil, nil, fmt.Errorf("append campaign change event: %w", err)
		}
		committedEvents = append(committedEvents, event)
	}
	return collectionRevisions, committedEvents, nil
}

func (store *Store) verifySchema(ctx context.Context) error {
	rows, err := store.db.QueryContext(ctx, `SELECT name, shape FROM campaign_collections ORDER BY name`)
	if err != nil {
		return fmt.Errorf("%w: read campaign collection schema: %v", ErrInvalidConfig, err)
	}
	defer rows.Close()
	actual := make(map[campaign.Collection]campaign.Shape)
	for rows.Next() {
		var collection campaign.Collection
		var shape campaign.Shape
		if err := rows.Scan(&collection, &shape); err != nil {
			return fmt.Errorf("%w: scan campaign collection schema: %v", ErrInvalidConfig, err)
		}
		actual[collection] = shape
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("%w: iterate campaign collection schema: %v", ErrInvalidConfig, err)
	}
	if len(actual) != len(campaign.Descriptors()) {
		return fmt.Errorf("%w: campaign collection schema is incomplete", ErrInvalidConfig)
	}
	for _, descriptor := range campaign.Descriptors() {
		if actual[descriptor.Name] != descriptor.Shape {
			return fmt.Errorf(
				"%w: collection %s shape is %q, want %q",
				ErrInvalidConfig,
				descriptor.Name,
				actual[descriptor.Name],
				descriptor.Shape,
			)
		}
	}
	return nil
}

func collectionStates(ctx context.Context, reader recordRowsQuery) ([]CollectionState, error) {
	rows, err := reader.QueryContext(ctx, `
		SELECT name, shape, materialized, revision, updated_at
		FROM campaign_collections
		ORDER BY name`)
	if err != nil {
		return nil, fmt.Errorf("read campaign collection states: %w", err)
	}
	defer rows.Close()
	states := make([]CollectionState, 0, len(campaign.Descriptors()))
	for rows.Next() {
		var state CollectionState
		var materialized int
		var updatedAt sql.NullString
		if err := rows.Scan(
			&state.Collection,
			&state.Shape,
			&materialized,
			&state.Revision,
			&updatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan campaign collection state: %w", err)
		}
		state.Materialized = materialized == 1
		if updatedAt.Valid {
			parsed, err := time.Parse(time.RFC3339Nano, updatedAt.String)
			if err != nil {
				return nil, fmt.Errorf("%w: invalid collection timestamp", ErrStorageInvariant)
			}
			state.UpdatedAt = &parsed
		}
		states = append(states, state)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate campaign collection states: %w", err)
	}
	return states, nil
}

func prepareTransaction(input Transaction) ([]preparedMutation, error) {
	if !unitofwork.ValidActorID(input.ActorID) || len(input.Mutations) == 0 || len(input.Mutations) > MaximumMutations {
		return nil, fmt.Errorf(
			"%w: actor and 1-%d mutations are required",
			ErrInvalidTransaction,
			MaximumMutations,
		)
	}
	if input.Role != campaign.RoleUnknown && input.Role != campaign.RoleDM && input.Role != campaign.RolePlayer {
		return nil, fmt.Errorf("%w: unknown role", ErrInvalidTransaction)
	}
	prepared := make([]preparedMutation, 0, len(input.Mutations))
	targets := make(map[string]struct{}, len(input.Mutations))
	for _, mutation := range input.Mutations {
		descriptor, ok := campaign.Describe(mutation.Collection)
		if !ok || mutation.ExpectedRevision < 0 ||
			(mutation.Kind != Put && mutation.Kind != Delete) {
			return nil, fmt.Errorf("%w: malformed mutation", ErrInvalidTransaction)
		}
		if err := campaign.ValidateKey(descriptor, mutation.Key); err != nil {
			return nil, err
		}
		target := string(mutation.Collection) + "\x00" + mutation.Key
		if _, duplicate := targets[target]; duplicate {
			return nil, fmt.Errorf("%w: duplicate mutation target", ErrInvalidTransaction)
		}
		targets[target] = struct{}{}
		entry := preparedMutation{Mutation: mutation}
		if mutation.Kind == Put {
			value, visibility, err := campaign.NormalizeRecord(descriptor, mutation.Key, mutation.Value)
			if err != nil {
				return nil, err
			}
			entry.value = value
			entry.visibility = visibility
		} else if mutation.ExpectedRevision == 0 || len(mutation.Value) != 0 {
			return nil, fmt.Errorf(
				"%w: delete requires a positive expected revision and no value",
				ErrInvalidTransaction,
			)
		}
		prepared = append(prepared, entry)
	}
	return prepared, nil
}

type recordScanner interface {
	Scan(...any) error
}

type recordRowsQuery interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

type recordQuery interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func readRecordVersion(
	ctx context.Context,
	query recordQuery,
	collection campaign.Collection,
	key string,
) (unitofwork.Version, error) {
	version, err := unitofwork.ScanVersion(query.QueryRowContext(ctx, `
		SELECT revision, deleted
		FROM campaign_record_versions
		WHERE collection_name = ? AND record_key = ?`,
		collection,
		key,
	))
	if errors.Is(err, unitofwork.ErrInvalidVersion) {
		return version, ErrStorageInvariant
	}
	if err != nil {
		return version, fmt.Errorf("read campaign record revision: %w", err)
	}
	return version, nil
}

func readRecord(
	ctx context.Context,
	query recordQuery,
	collection campaign.Collection,
	key string,
) (Record, bool, error) {
	record, err := scanRecord(query.QueryRowContext(ctx, `
		SELECT collection_name, record_key, position, body_json, visibility,
		       revision, created_at, updated_at
		FROM campaign_records
		WHERE collection_name = ? AND record_key = ?`,
		collection,
		key,
	))
	if errors.Is(err, sql.ErrNoRows) {
		return Record{}, false, nil
	}
	if err != nil {
		return Record{}, false, err
	}
	return record, true, nil
}

func scanRecord(scanner recordScanner) (Record, error) {
	var record Record
	var value, createdAt, updatedAt string
	if err := scanner.Scan(
		&record.Collection,
		&record.Key,
		&record.Position,
		&value,
		&record.Visibility,
		&record.Revision,
		&createdAt,
		&updatedAt,
	); err != nil {
		return Record{}, err
	}
	created, createdErr := time.Parse(time.RFC3339Nano, createdAt)
	updated, updatedErr := time.Parse(time.RFC3339Nano, updatedAt)
	if createdErr != nil || updatedErr != nil || !json.Valid([]byte(value)) ||
		record.Revision < 1 || record.Position < 0 ||
		(record.Visibility != campaign.VisibilityPublic && record.Visibility != campaign.VisibilityDM) {
		return Record{}, ErrStorageInvariant
	}
	record.Value = json.RawMessage(value)
	record.CreatedAt = created
	record.UpdatedAt = updated
	return record, nil
}

func nextPosition(
	ctx context.Context,
	transaction *sql.Tx,
	collection campaign.Collection,
) (int64, error) {
	var position int64
	if err := transaction.QueryRowContext(ctx, `
		SELECT COALESCE(MAX(position), -1) + 1
		FROM campaign_records
		WHERE collection_name = ?`,
		collection,
	).Scan(&position); err != nil {
		return 0, fmt.Errorf("allocate campaign record position: %w", err)
	}
	return position, nil
}

func recordCommit(
	ctx context.Context,
	transaction *sql.Tx,
	actorID string,
	occurredAt time.Time,
	mutations []preparedMutation,
	results []MutationResult,
) (int64, error) {
	insert, err := transaction.ExecContext(ctx, `
		INSERT INTO campaign_commits(actor_id, occurred_at, mutation_count)
		VALUES (?, ?, ?)`,
		actorID,
		occurredAt.Format(time.RFC3339Nano),
		len(mutations),
	)
	if err != nil {
		return 0, fmt.Errorf("record campaign commit: %w", err)
	}
	commitID, err := insert.LastInsertId()
	if err != nil {
		return 0, fmt.Errorf("read campaign commit id: %w", err)
	}
	for index, mutation := range mutations {
		result := results[index]
		if _, err := transaction.ExecContext(ctx, `
			INSERT INTO campaign_commit_records(
				commit_id, ordinal, collection_name, record_key, action,
				before_revision, after_revision, visibility
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			commitID,
			index,
			mutation.Collection,
			mutation.Key,
			mutation.Kind,
			result.BeforeRevision,
			result.AfterRevision,
			result.Visibility,
		); err != nil {
			return 0, fmt.Errorf("record campaign commit target: %w", err)
		}
	}
	return commitID, nil
}
