package handler

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"syntopica-backend/internal/reader/repository"
)

// Ingest-stats window bounds: hours defaults to 24 and is capped at a week, so
// the endpoint cannot be used as an arbitrary-range table scanner
// (idx_articles_created_at keeps the ≤168h window an index range scan).
const (
	defaultIngestStatsHours = 24
	maxIngestStatsHours     = 168
)

// errInvalidHours → 400. The value is never silently replaced by the default.
var errInvalidHours = errors.New("invalid hours: expected an integer between 1 and 168")

// GetIngestStats — GET /api/feeds/ingest-stats?hours=24 (spec
// home-pipeline-data「GET /api/feeds/ingest-stats 端点契约」): per-feed number
// of articles INGESTED inside the window, i.e. articles.created_at >=
// now-hours (never pub_date). Read-only aggregate, no writes.
//
// This is the one endpoint allowed NOT to filter archived rows
// (article-retention explicit exception): CleanupOldArticles archives
// "old pub_date, ingested just now" rows at once, so filtering under-counts.
// Stock-type statistics (article total / unread / feed article_count) keep
// their archived = false filter untouched.
//
// Invalid hours → 400; aggregation failure → 500. Feeds with zero in-window
// articles are omitted from feeds[] (the caller already holds the full feed
// list); total = Σcount.
func GetIngestStats(c *gin.Context) {
	hours, err := parseIngestStatsHours(c.Query("hours"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   err.Error(),
		})
		return
	}

	// Window lower bound is computed here, not in SQL: the DSN carries no
	// TimeZone, so DB-side DATE()/now() would resolve against an implicit zone
	// (same reasoning as sourcestats.cutoffFor).
	since := time.Now().Add(-time.Duration(hours) * time.Hour)

	feeds, err := repository.Repo.CountArticlesIngestedByFeed(c.Request.Context(), since)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"error":   err.Error(),
		})
		return
	}
	if feeds == nil {
		feeds = []repository.FeedIngestCount{} // JSON "[]", never null
	}
	var total int64
	for _, f := range feeds {
		total += f.Count
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"hours": hours,
			"total": total,
			"feeds": feeds,
		},
	})
}

// parseIngestStatsHours resolves the raw hours parameter: "" → 24; an integer
// in [1, 168] → the value; anything else → an error wrapping errInvalidHours.
func parseIngestStatsHours(raw string) (int, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return defaultIngestStatsHours, nil
	}
	hours, err := strconv.Atoi(raw)
	if err != nil || hours < 1 || hours > maxIngestStatsHours {
		return 0, fmt.Errorf("%w: got %q", errInvalidHours, raw)
	}
	return hours, nil
}
