package campaigndata

import (
	"time"

	"github.com/pjunak/ttrpg-codex/internal/domain/campaign"
)

// PlanImport uses the interactive mutation planner without publishing. The
// caller retains the exact transaction and guards the supplied snapshot before
// publication. This is a host-only boundary, not add-on mutation authority.
func PlanImport(snapshot campaign.Snapshot, actorID string, requested []campaign.Mutation, at time.Time) (campaign.Transaction, error) {
	planner := newMutationPlanner(snapshot, func() time.Time { return at })
	for _, mutation := range requested {
		if err := planner.applyRequested(WriteDM, mutation); err != nil {
			return campaign.Transaction{}, err
		}
	}
	if err := planner.applyDerivedPolicies(); err != nil {
		return campaign.Transaction{}, err
	}
	return planner.transaction(actorID, WriteDM)
}

func ImportRelationshipTargets(snapshot campaign.Snapshot) (map[string]campaign.Collection, error) {
	return newMutationPlanner(snapshot, time.Now).relationshipTargetKinds()
}
