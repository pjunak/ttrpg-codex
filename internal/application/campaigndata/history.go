package campaigndata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
)

// ErrVersionMissing means the history no longer holds the asked version.
var ErrVersionMissing = errors.New("campaign record version is not available")

// maximumDeletions bounds the list of deleted entries.
const maximumDeletions = 200

// VersionStore reads the stored versions of records.
type VersionStore interface {
	Versions(context.Context, campaign.Collection, string) ([]campaign.Version, error)
	Version(context.Context, campaign.Collection, string, int64) (campaign.Version, error)
	CommitVersions(context.Context, int64) ([]campaign.Version, error)
	Deletions(context.Context) ([]campaign.Version, error)
}

// History shows how entries changed and puts earlier versions back.
type History struct {
	service  *Service
	versions VersionStore
}

func NewHistory(service *Service, versions VersionStore) (*History, error) {
	if service == nil || versions == nil {
		return nil, ErrInvalidConfig
	}
	return &History{service: service, versions: versions}, nil
}

// EntryVersion is one version of an entry as a reader may see it. Value is the
// entry after the change, or absent for a deletion.
type EntryVersion struct {
	Revision int64           `json:"revision"`
	At       time.Time       `json:"at"`
	By       campaign.Role   `json:"by"`
	Kind     string          `json:"kind"`
	Fields   []string        `json:"fields"`
	Value    json.RawMessage `json:"value,omitempty"`
}

// DeletedEntry is an entry that can be brought back.
type DeletedEntry struct {
	Collection campaign.Collection `json:"collection"`
	Key        string              `json:"key"`
	Name       string              `json:"name"`
	Revision   int64               `json:"revision"`
	At         time.Time           `json:"at"`
	By         campaign.Role       `json:"by"`
}

// RestoreRequest names the version to put back. ExpectedRevision is the
// entry's current revision; for a deleted entry both are its deletion.
type RestoreRequest struct {
	Collection       campaign.Collection
	Key              string
	Revision         int64
	ExpectedRevision int64
}

// Entry lists the versions of one entry, newest first. A player sees only the
// versions that were visible to players and changed something they could see.
func (history *History) Entry(
	ctx context.Context, role ViewRole, collection campaign.Collection, key string,
) ([]EntryVersion, error) {
	if !isPage(collection) {
		return nil, campaign.ErrInvalidCollection
	}
	snapshot, err := history.service.repository.Snapshot(ctx, true)
	if err != nil {
		return nil, fmt.Errorf("read campaign snapshot: %w", err)
	}
	reader, err := newVersionReader(snapshot, role)
	if err != nil {
		return nil, err
	}
	if !reader.current(collection, key) {
		return nil, campaign.ErrNotFound
	}
	stored, err := history.versions.Versions(ctx, collection, key)
	if err != nil {
		return nil, err
	}
	result := make([]EntryVersion, 0, len(stored))
	for index, version := range stored {
		if !reader.shows(version) {
			continue
		}
		entry := EntryVersion{Revision: version.Revision, At: version.At, By: version.Role, Kind: "deleted", Fields: []string{}}
		if !version.Deleted {
			change := versionChange(version, stored[index+1:], role)
			// A version without a writer only shows where the history starts.
			if change == nil && version.Role != campaign.RoleUnknown {
				continue
			}
			entry.Kind = "earlier"
			if change != nil && version.Role != campaign.RoleUnknown {
				entry.Kind, entry.Fields = change.Kind, change.Fields
				if change.Kind == "created" && index+1 < len(stored) && stored[index+1].Deleted {
					entry.Kind = "restored"
				}
			}
			if entry.Value, err = reader.project(version); err != nil {
				return nil, err
			}
		}
		result = append(result, entry)
	}
	return result, nil
}

// Deleted lists the entries that can be brought back, newest first. Players
// see what players deleted: the DM may delete an entry to take it from them.
func (history *History) Deleted(ctx context.Context, role ViewRole) ([]DeletedEntry, error) {
	stored, err := history.versions.Deletions(ctx)
	if err != nil {
		return nil, err
	}
	snapshot, err := history.service.repository.Snapshot(ctx, true)
	if err != nil {
		return nil, fmt.Errorf("read campaign snapshot: %w", err)
	}
	reader, err := newVersionReader(snapshot, role)
	if err != nil {
		return nil, err
	}
	result := []DeletedEntry{}
	for _, version := range stored {
		if len(result) == maximumDeletions {
			break
		}
		if !isPage(version.Collection) || !reader.showsDeletion(version) {
			continue
		}
		var named struct {
			Name string `json:"name"`
		}
		_ = json.Unmarshal(version.Value, &named)
		result = append(result, DeletedEntry{
			Collection: version.Collection, Key: version.Key, Name: named.Name,
			Revision: version.Revision, At: version.At, By: version.Role,
		})
	}
	return result, nil
}

// Restore puts an earlier version back as an ordinary new change, so it can be
// undone as well. An entry keeps its present visibility, and links to entries
// that are gone are left out. A deleted entry returns with the relationships
// and mentions its deletion removed.
func (history *History) Restore(
	ctx context.Context, authority MutationAuthority, request RestoreRequest,
) (campaign.Commit, error) {
	if authority.Role != WritePlayer && authority.Role != WriteDM || authority.ActorID == "" {
		return campaign.Commit{}, ErrInvalidAuthority
	}
	if !isPage(request.Collection) {
		return campaign.Commit{}, campaign.ErrInvalidCollection
	}
	role := ViewPublic
	if authority.Role == WriteDM {
		role = ViewDM
	}
	snapshot, err := history.service.repository.Snapshot(ctx, true)
	if err != nil {
		return campaign.Commit{}, fmt.Errorf("read campaign snapshot: %w", err)
	}
	reader, err := newVersionReader(snapshot, role)
	if err != nil {
		return campaign.Commit{}, err
	}
	version, err := history.versions.Version(ctx, request.Collection, request.Key, request.Revision)
	if errors.Is(err, campaign.ErrNotFound) {
		return campaign.Commit{}, ErrVersionMissing
	}
	if err != nil {
		return campaign.Commit{}, err
	}
	planner := newMutationPlanner(snapshot, history.service.now)
	if version.Deleted {
		err = history.restoreDeleted(ctx, planner, reader, version, request)
	} else {
		err = restoreVersion(planner, reader, authority.Role, version, request)
	}
	if err != nil {
		return campaign.Commit{}, err
	}
	if err := planner.applyDerivedPolicies(); err != nil {
		return campaign.Commit{}, err
	}
	prepared, err := planner.transaction(authority.ActorID, authority.Role)
	if err != nil {
		return campaign.Commit{}, err
	}
	commit, err := history.service.repository.Transact(ctx, prepared)
	if err != nil {
		return campaign.Commit{}, err
	}
	commit = planner.receipt(commit)
	for _, result := range commit.Results {
		if result.Collection == request.Collection && result.Key == request.Key {
			commit.Results = []campaign.MutationResult{result}
			break
		}
	}
	return commit, nil
}

func restoreVersion(
	planner *mutationPlanner, reader *versionReader, role WriteRole,
	version campaign.Version, request RestoreRequest,
) error {
	if !reader.current(version.Collection, version.Key) {
		return campaign.ErrNotFound
	}
	if !reader.shows(version) {
		return ErrVersionMissing
	}
	body, err := reader.project(version)
	if err != nil {
		return err
	}
	current := planner.original[mutationTarget(version.Collection, version.Key)]
	descriptor, _ := campaign.Describe(version.Collection)
	if descriptor.VisibilityBearing {
		body, err = transformObject(body, func(value map[string]any) { value["visibility"] = string(current.Visibility) })
		if err != nil {
			return err
		}
	}
	return planner.applyRequested(role, campaign.Mutation{
		Kind: campaign.Put, Collection: version.Collection, Key: version.Key,
		ExpectedRevision: request.ExpectedRevision, Value: body,
	})
}

// restoreDeleted brings back everything one deletion changed. A player may do
// that for what a player deleted, hidden parts included, so it runs with the
// DM's rules; those parts stay hidden.
func (history *History) restoreDeleted(
	ctx context.Context, planner *mutationPlanner, reader *versionReader,
	deletion campaign.Version, request RestoreRequest,
) error {
	if !reader.showsDeletion(deletion) || request.ExpectedRevision != deletion.Revision {
		return ErrVersionMissing
	}
	if _, exists := planner.record(deletion.Collection, deletion.Key); exists {
		return campaign.ErrConflict
	}
	restore := func(version campaign.Version) error {
		body, err := transformObject(version.Value, func(value map[string]any) {
			ids := planner.identityIDs(false)
			closeReferences(version.Collection, value, ids)
			detachMissingClues(value, ids)
		})
		if err != nil {
			return err
		}
		return planner.applyRequested(WriteDM, campaign.Mutation{
			Kind: campaign.Put, Collection: version.Collection, Key: version.Key,
			ExpectedRevision: version.Revision, Value: body,
		})
	}
	if err := restore(deletion); err != nil {
		return err
	}
	commit, err := history.versions.CommitVersions(ctx, deletion.CommitID)
	if err != nil {
		return err
	}
	for _, version := range commit {
		record, exists := planner.record(version.Collection, version.Key)
		switch {
		case version.Collection == deletion.Collection && version.Key == deletion.Key:
		case version.Deleted && !exists && version.Collection == campaign.Relationships:
			connected, err := planner.relationshipConnected(version.Value)
			if err != nil {
				return err
			}
			if connected {
				if err := restore(version); err != nil {
					return err
				}
			}
		case !version.Deleted && exists && record.Revision == version.Revision:
			before, err := history.versions.Version(ctx, version.Collection, version.Key, version.Revision-1)
			if errors.Is(err, campaign.ErrNotFound) {
				continue
			}
			if err != nil {
				return err
			}
			if version.Collection == campaign.Settings {
				err = planner.storeRaw(record, before.Value)
			} else if value, decodeErr := objectValue(before.Value); decodeErr != nil {
				err = decodeErr
			} else {
				err = planner.storeObject(record, value)
			}
			if err != nil {
				return err
			}
		}
	}
	return nil
}

func (planner *mutationPlanner) relationshipConnected(raw json.RawMessage) (bool, error) {
	value, err := objectValue(raw)
	if err != nil {
		return false, err
	}
	kinds, err := planner.relationshipTargetKinds()
	if err != nil {
		return false, err
	}
	typeID, _ := value["type"].(string)
	target := kinds[typeID]
	if target == "" {
		target = campaign.Characters
	}
	ids := planner.identityIDs(false)
	return validScalarReference(value["source"], ids[campaign.Characters]) &&
		validScalarReference(value["target"], ids[target]), nil
}

// versionReader applies today's rules about hidden entries to older versions.
type versionReader struct {
	role    ViewRole
	planner *mutationPlanner
	hidden  hiddenRecords
	ids     map[campaign.Collection]map[string]struct{}
}

func newVersionReader(snapshot campaign.Snapshot, role ViewRole) (*versionReader, error) {
	if role != ViewPublic && role != ViewDM {
		return nil, ErrInvalidConfig
	}
	planner := newMutationPlanner(snapshot, time.Now)
	ids := planner.identityIDs(role == ViewPublic)
	ids[campaign.Factions]["neutral"] = struct{}{}
	ids[campaign.Factions]["party"] = struct{}{}
	return &versionReader{role: role, planner: planner, hidden: findHiddenRecords(snapshot.Records), ids: ids}, nil
}

// current says whether the entry exists for this reader today.
func (reader *versionReader) current(collection campaign.Collection, key string) bool {
	record, exists := reader.planner.record(collection, key)
	return exists && (reader.role == ViewDM ||
		record.Visibility == campaign.VisibilityPublic && !reader.hidden.has(collection, key))
}

func (reader *versionReader) shows(version campaign.Version) bool {
	if reader.role == ViewDM {
		return true
	}
	if version.Visibility != campaign.VisibilityPublic || version.Deleted && version.Role != campaign.RolePlayer {
		return false
	}
	if version.Collection != campaign.Companions {
		return true
	}
	var value map[string]json.RawMessage
	_ = json.Unmarshal(version.Value, &value)
	return !reader.hidden.ownerHidden(value)
}

func (reader *versionReader) showsDeletion(version campaign.Version) bool {
	return version.Deleted && reader.shows(version)
}

func (reader *versionReader) project(version campaign.Version) (json.RawMessage, error) {
	return transformObject(version.Value, func(value map[string]any) {
		if reader.role == ViewPublic {
			for _, field := range campaign.DMOnlyFields(version.Collection) {
				delete(value, field)
			}
			authoredText(value, func(_, text string) string { return reader.hidden.unlink(text) })
			hideClues(value, reader.ids)
		} else {
			detachMissingClues(value, reader.ids)
		}
		closeReferences(version.Collection, value, reader.ids)
		delete(value, "lastChange")
	})
}

// closeReferences leaves out references to entries that are not in ids.
func closeReferences(
	collection campaign.Collection, value map[string]any, ids map[campaign.Collection]map[string]struct{},
) {
	for _, reference := range campaign.ReferenceFields(collection) {
		hideUnavailableReference(value, reference, ids[reference.Target])
	}
	if collection == campaign.Companions {
		closeCompanionOwner(value, ids)
	}
}

// versionChange is what a version changed for one kind of reader, or nil.
func versionChange(version campaign.Version, older []campaign.Version, role ViewRole) *recordActivity {
	descriptor, _ := campaign.Describe(version.Collection)
	if !descriptor.VisibilityBearing {
		before := campaign.Record{}
		if len(older) > 0 && !older[0].Deleted {
			before = versionRecord(older[0])
		}
		return nextActivity(before, versionRecord(version), nil, false, version.At.UnixMilli())
	}
	stored := readStoredActivity(version.Value)
	change := stored.Public
	if role == ViewDM {
		change = stored.DM
	}
	// A summary from before this version says that nothing changed for the reader.
	var saved struct {
		UpdatedAt int64 `json:"updatedAt"`
	}
	if change == nil || json.Unmarshal(version.Value, &saved) != nil || change.At != saved.UpdatedAt {
		return nil
	}
	return change
}

func versionRecord(version campaign.Version) campaign.Record {
	return campaign.Record{Collection: version.Collection, Key: version.Key, Value: version.Value}
}

// isPage says whether a collection holds entries with a page of their own.
func isPage(collection campaign.Collection) bool {
	for _, page := range linkPages {
		if page.collection == collection {
			return true
		}
	}
	return false
}
