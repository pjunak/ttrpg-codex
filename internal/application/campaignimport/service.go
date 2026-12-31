package campaignimport

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"sync"
	"time"

	"github.com/pjunak/ttrpg-codex/internal/application/addondata"
	"github.com/pjunak/ttrpg-codex/internal/application/campaigndata"
	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/addondatastore"
	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/unitofwork"
	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
	"github.com/santhosh-tekuri/jsonschema/v6"
)

// Contributor prepares the part of a bundle that belongs to an add-on.
type Contributor interface {
	PrepareCampaignContribution(context.Context, workerrpc.Actor, string, string, json.RawMessage) (addondatastore.Transaction, error)
}

// AddonDataValidator applies the add-on data write rules to a contribution.
type AddonDataValidator interface {
	ValidateImport(context.Context, addondatastore.Transaction) error
}
type Service struct {
	db           *sql.DB
	core         campaigndata.Repository
	addons       *addondatastore.Store
	addonRules   AddonDataValidator
	contributors Contributor
	schema       *jsonschema.Schema
	now          func() time.Time
	mu           sync.Mutex
	plans        map[string]plan
}
type plan struct {
	bytes   int
	actorID string
	expires time.Time
	states  []campaign.CollectionState
	core    campaign.Transaction
	addons  []addondatastore.Transaction
	receipt Receipt
}

// Receipt confirms a written bundle.
type Receipt struct {
	ContractVersion string `json:"contractVersion"`
	Writes          int    `json:"writes"`
}

// Change is one record a bundle writes, exactly as it will be stored.
type Change struct {
	// A core collection, or `<add-on>/<collection>`.
	Collection string          `json:"collection"`
	ID         string          `json:"id"`
	Operation  string          `json:"operation"`
	Label      string          `json:"label"`
	Value      json.RawMessage `json:"value,omitempty"`
}

// Preview is everything a bundle writes, and the token that writes it.
type Preview struct {
	ContractVersion string   `json:"contractVersion"`
	Token           string   `json:"token"`
	Changes         []Change `json:"changes"`
}

func New(db *sql.DB, core campaigndata.Repository, addons *addondatastore.Store, addonRules AddonDataValidator, contributors Contributor) (*Service, error) {
	if db == nil || core == nil || addons == nil || addonRules == nil {
		return nil, errors.New("campaign import stores are required")
	}
	schema, err := compileSchema()
	if err != nil {
		return nil, err
	}
	return &Service{db: db, core: core, addons: addons, addonRules: addonRules, contributors: contributors, schema: schema, now: time.Now, plans: map[string]plan{}}, nil
}
func problem(kind, message string) error {
	return workerrpc.NewRPCError(workerrpc.JSONRPCApplication, kind, message, false, nil)
}

// Refusal is a bundle the DM has to correct, with what is wrong in it.
type Refusal struct{ Reason error }

func (refusal *Refusal) Error() string { return refusal.Reason.Error() }
func (refusal *Refusal) Unwrap() error { return refusal.Reason }

// Preview checks a bundle and retains its exact plan. Nothing is written yet,
// and whatever the bundle says, new entries will start hidden.
func (service *Service) Preview(ctx context.Context, actorID string, body json.RawMessage) (Preview, error) {
	snapshot, err := service.core.Snapshot(ctx, true)
	if err != nil {
		return Preview{}, err
	}
	requested, contributions, err := service.prepareDocument(body, snapshot)
	if err != nil {
		return Preview{}, &Refusal{Reason: err}
	}
	if err := hide(requested); err != nil {
		return Preview{}, err
	}
	at := service.now().UTC()
	transaction := campaign.Transaction{ActorID: actorID}
	if len(requested) > 0 {
		transaction, err = campaigndata.PlanImport(snapshot, actorID, requested, at)
		if err != nil {
			return Preview{}, &Refusal{Reason: err}
		}
	}
	preview := Preview{ContractVersion: "campaign-bundle-review.v1", Changes: []Change{}}
	retained := plan{actorID: actorID, expires: at.Add(15 * time.Minute), states: snapshot.States, core: transaction}
	for _, mutation := range transaction.Mutations {
		operation := "create"
		if mutation.ExpectedRevision > 0 {
			operation = "update"
		}
		if mutation.Kind == campaign.Delete {
			operation = "delete"
		}
		preview.Changes = append(preview.Changes, Change{Collection: string(mutation.Collection), ID: mutation.Key, Operation: operation, Label: recordLabel(mutation.Value, mutation.Key), Value: mutation.Value})
	}
	for _, entry := range contributions {
		if service.contributors == nil {
			return Preview{}, problem(workerrpc.KindUnavailable, "A requested bundle contributor is unavailable.")
		}
		body, _ := json.Marshal(entry.Document)
		contribution, err := service.contributors.PrepareCampaignContribution(ctx, workerrpc.Actor{Role: "dm", ID: actorID}, entry.AddonID, entry.ContributorID, body)
		if err != nil {
			return Preview{}, err
		}
		// The host-selected definition and namespace are never supplied by the bundle.
		if contribution.AddonID != entry.AddonID {
			return Preview{}, errors.New("contributor namespace mismatch")
		}
		contribution.ActorID = actorID
		if err := service.addonRules.ValidateImport(ctx, contribution); err != nil {
			return Preview{}, contributionProblem(err)
		}
		retained.addons = append(retained.addons, contribution)
		for _, mutation := range contribution.Mutations {
			operation := "create"
			if mutation.ExpectedRevision > 0 {
				operation = "update"
			}
			if mutation.Kind == addondatastore.Delete {
				operation = "delete"
			}
			preview.Changes = append(preview.Changes, Change{Collection: entry.AddonID + "/" + mutation.Definition.ID, ID: mutation.Key, Operation: operation, Label: recordLabel(mutation.Value, mutation.Key), Value: mutation.Value})
		}
	}
	if len(preview.Changes) == 0 || len(preview.Changes) > 256 {
		return Preview{}, problem(workerrpc.KindValidationFailed, "A bundle must produce between 1 and 256 writes.")
	}
	retained.receipt = Receipt{ContractVersion: "campaign-bundle-receipt.v1", Writes: len(preview.Changes)}
	token, err := randomID()
	if err != nil {
		return Preview{}, err
	}
	preview.Token = token
	encoded, _ := json.Marshal(preview)
	if len(encoded) > 8<<20 {
		return Preview{}, problem(workerrpc.KindValidationFailed, "The review exceeds the 8 MiB limit.")
	}
	if err = ctx.Err(); err != nil {
		return Preview{}, err
	}
	service.mu.Lock()
	defer service.mu.Unlock()
	for token, plan := range service.plans {
		if !at.Before(plan.expires) {
			delete(service.plans, token)
		}
	}
	retained.bytes = len(encoded)
	totalBytes := retained.bytes
	for _, pending := range service.plans {
		totalBytes += pending.bytes
	}
	if len(service.plans) >= 128 || totalBytes > 32<<20 {
		return Preview{}, problem(workerrpc.KindRateLimited, "Too many retained previews. Cancel an unused preview.")
	}
	service.plans[token] = retained
	return preview, nil
}
func recordLabel(body json.RawMessage, key string) string {
	var fields map[string]any
	_ = json.Unmarshal(body, &fields)
	for _, field := range []string{"name", "title", "label"} {
		if value, ok := fields[field].(string); ok && value != "" {
			runes := []rune(value)
			return string(runes[:min(len(runes), 200)])
		}
	}
	runes := []rune(key)
	return string(runes[:min(len(runes), 200)])
}

func (service *Service) take(actorID, token string) (plan, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	retained, ok := service.plans[token]
	if !ok || retained.actorID != actorID {
		return plan{}, problem(workerrpc.KindNotFound, "The preview is missing or belongs to another session.")
	}
	delete(service.plans, token)
	if !service.now().Before(retained.expires) {
		return plan{}, problem(workerrpc.KindNotFound, "The preview expired.")
	}
	return retained, nil
}
func (service *Service) Cancel(actorID, token string) error {
	_, err := service.take(actorID, token)
	return err
}

// Commit writes a reviewed plan in one transaction, or nothing.
func (service *Service) Commit(ctx context.Context, actorID, token string) (Receipt, error) {
	retained, err := service.take(actorID, token)
	if err != nil {
		return Receipt{}, err
	}
	// Data-set revision guards below prove the data is unchanged since preview;
	// this repeats the generation checks that can change without a write.
	for _, contribution := range retained.addons {
		if err := service.addonRules.ValidateImport(ctx, contribution); err != nil {
			return Receipt{}, contributionProblem(err)
		}
	}
	err = unitofwork.Run(ctx, service.db, func(ctx context.Context, tx *sql.Tx) error {
		for _, state := range retained.states {
			var revision int64
			if err := tx.QueryRowContext(ctx, "SELECT revision FROM campaign_collections WHERE name=?", state.Collection).Scan(&revision); err != nil {
				return err
			}
			if revision != state.Revision {
				return campaign.ErrConflict
			}
		}
		for _, contribution := range retained.addons {
			for _, guard := range contribution.ExpectedDataSets {
				var revision int64
				err := tx.QueryRowContext(ctx, `SELECT revision FROM addon_data_sets WHERE addon_id=? AND data_kind=? AND data_id=?`, contribution.AddonID, guard.Kind, guard.DataID).Scan(&revision)
				if err != nil && !errors.Is(err, sql.ErrNoRows) {
					return err
				}
				if revision != guard.Revision {
					return addondatastore.ErrConflict
				}
			}
			if err := guardGeneration(ctx, tx, contribution.AddonID, contribution.GenerationID); err != nil {
				return err
			}
		}
		if len(retained.core.Mutations) > 0 {
			if _, err := service.core.Transact(ctx, retained.core); err != nil {
				return err
			}
		}
		for _, contribution := range retained.addons {
			if len(contribution.Mutations) > 0 {
				if _, err := service.addons.Transact(ctx, contribution); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		if errors.Is(err, campaign.ErrConflict) || errors.Is(err, addondatastore.ErrConflict) {
			return Receipt{}, problem(workerrpc.KindConflict, "The data or generation changed. Review a new preview.")
		}
		return Receipt{}, err
	}
	return retained.receipt, nil
}
func contributionProblem(err error) error {
	switch {
	case errors.Is(err, addondata.ErrInactiveGeneration):
		return problem(workerrpc.KindConflict, "An add-on in this bundle is not active or is being updated. Review a new preview.")
	case errors.Is(err, addondata.ErrInvalidRequest), errors.Is(err, addondata.ErrUniqueIndexConflict):
		return problem(workerrpc.KindValidationFailed, "The bundle's add-on data breaks that add-on's data rules.")
	}
	return err
}
func guardGeneration(ctx context.Context, tx *sql.Tx, addonID, generation string) error {
	var active bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM addon_package_states WHERE addon_id=? AND active_generation_id=?)", addonID, generation).Scan(&active); err != nil {
		return err
	}
	if !active {
		return campaign.ErrConflict
	}
	return nil
}
