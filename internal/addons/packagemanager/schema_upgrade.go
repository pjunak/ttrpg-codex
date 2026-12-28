package packagemanager

import (
	"context"

	"github.com/pjunak/ttrpg-codex/internal/addons/datalifecycle"
)

// SchemaReviewRecovery returns the saved data as it was before a reviewed update.
func (manager *Manager) SchemaReviewRecovery(ctx context.Context, id string) ([]byte, error) {
	coordinator, ok := manager.dataLifecycle.(datalifecycle.UpdateData)
	if !ok {
		return nil, datalifecycle.ErrUpgradeUnavailable
	}
	return coordinator.SchemaReviewRecovery(ctx, id)
}
