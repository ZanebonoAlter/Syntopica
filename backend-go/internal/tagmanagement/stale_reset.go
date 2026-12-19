package tagging

import (
	"context"
	"fmt"

	"syntopica-backend/internal/tagmanagement/repository"
)

// ResetStaleTagJobs clears tag jobs stuck in 'leased' at startup against the
// domain's initialized repository DB.
func ResetStaleTagJobs(ctx context.Context) (int64, error) {
	if repository.Repo == nil || repository.Repo.DB() == nil {
		return 0, fmt.Errorf("stale tag job reset: database unavailable")
	}
	return repository.ResetStaleTagJobs(ctx, repository.Repo.DB())
}
