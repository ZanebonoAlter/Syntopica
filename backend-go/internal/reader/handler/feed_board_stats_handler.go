package handler

import (
	"context"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/sync/singleflight"

	"syntopica-backend/internal/reader/repository"
	tagging "syntopica-backend/internal/tagmanagement"
)

// GetBoardHitStats — GET /api/feeds/board-hit-stats?window=7 (spec: 按订阅源
// 聚合端点). Read-only: one batched aggregation over all feeds, no writes, no
// tagging/matching side effects. Invalid window → 400 (never a silent
// fallback to the default); aggregation failure → 500.
//
// The aggregate costs 1.2s (7d) / 2.3s (90d), so results are memoized per
// window in a process-local cache (boardHitStats) for boardHitStatsCacheTTL.
// The 口径 itself is NOT touched: it stays the single implementation in
// sourcestats.FeedBoardHitStats (per-article dedup / archived included /
// window whitelist).
func GetBoardHitStats(c *gin.Context) {
	windowDays, err := tagging.ParseWindow(c.Query("window"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   err.Error(),
		})
		return
	}

	stats, err := boardHitStats.get(c.Request.Context(), windowDays)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"error":   err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"items": stats,
		},
	})
}

// boardHitStatsCacheTTL is how long a computed window is reused. A constant
// on purpose (no config knob): the inputs move slowly relative to the home
// page's polling budget, and a stale-by-≤10min hit rate is acceptable.
const boardHitStatsCacheTTL = 10 * time.Minute

// computeBoardHitStats is the uncached aggregate behind the cache.
func computeBoardHitStats(ctx context.Context, windowDays int) ([]tagging.FeedStat, error) {
	return tagging.FeedBoardHitStats(ctx, repository.Repo.DB(), windowDays)
}

// boardHitStats is the process-local cache behind GET /api/feeds/board-hit-stats
// (the home page's ① 信源港 and ⑤ 标签库 share window=7). repository.Repo is
// only touched inside the compute closure, i.e. after wiring at startup.
var boardHitStats = newBoardHitStatsCache(boardHitStatsCacheTTL, time.Now, computeBoardHitStats)

type boardHitStatsEntry struct {
	stats     []tagging.FeedStat
	expiresAt time.Time
}

// boardHitStatsCache memoizes sourcestats.FeedBoardHitStats, one entry per
// window. Keys are bounded by sourcestats.ParseWindow's whitelist {7,30,90},
// so the map cannot grow unbounded. ttl / now / compute are seams for tests.
type boardHitStatsCache struct {
	ttl        time.Duration
	now        func() time.Time
	compute    func(ctx context.Context, windowDays int) ([]tagging.FeedStat, error)
	mu         sync.RWMutex
	entries    map[int]*boardHitStatsEntry
	generation uint64
	inflight   singleflight.Group
}

func newBoardHitStatsCache(
	ttl time.Duration,
	now func() time.Time,
	compute func(ctx context.Context, windowDays int) ([]tagging.FeedStat, error),
) *boardHitStatsCache {
	return &boardHitStatsCache{
		ttl:     ttl,
		now:     now,
		compute: compute,
		entries: make(map[int]*boardHitStatsEntry),
	}
}

// fresh returns the unexpired entry for windowDays, if any.
func (c *boardHitStatsCache) fresh(windowDays int) (*boardHitStatsEntry, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	entry, ok := c.entries[windowDays]
	if !ok || !c.now().Before(entry.expiresAt) {
		return nil, false
	}
	return entry, true
}

// InvalidateBoardHitStatsCache drops every cached window after a feed write.
// The generation change also prevents an aggregate that was already in flight
// before the write from repopulating the cache with pre-write data.
func InvalidateBoardHitStatsCache() {
	boardHitStats.invalidate()
}

func (c *boardHitStatsCache) invalidate() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.generation++
	clear(c.entries)
}

// get returns the cached stats for windowDays or computes them once.
//   - A failed aggregate is returned and NOT cached, so one failure never pins
//     the window for a whole TTL: the next request retries.
//   - Concurrent misses for the same window share one computation
//     (single-flight), which runs under the first caller's request context.
func (c *boardHitStatsCache) get(ctx context.Context, windowDays int) ([]tagging.FeedStat, error) {
	if entry, ok := c.fresh(windowDays); ok {
		return entry.stats, nil
	}

	c.mu.RLock()
	generation := c.generation
	c.mu.RUnlock()
	flightKey := strconv.Itoa(windowDays) + ":" + strconv.FormatUint(generation, 10)
	value, err, _ := c.inflight.Do(flightKey, func() (interface{}, error) {
		// Double-check: another caller may have filled this window between our
		// fast-path miss and this flight.
		if entry, ok := c.fresh(windowDays); ok {
			return entry.stats, nil
		}
		stats, err := c.compute(ctx, windowDays)
		if err != nil {
			return nil, err
		}
		c.mu.Lock()
		if c.generation == generation {
			c.entries[windowDays] = &boardHitStatsEntry{stats: stats, expiresAt: c.now().Add(c.ttl)}
		}
		c.mu.Unlock()
		return stats, nil
	})
	if err != nil {
		return nil, err
	}
	return value.([]tagging.FeedStat), nil
}
