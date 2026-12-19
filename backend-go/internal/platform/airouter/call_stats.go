package airouter

import (
	"context"
	"sync"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/logging"
)

type statsKey struct {
	hour                               time.Time
	capability, route, provider, model string
}

type callOutcome struct {
	start                       time.Time
	key                         statsKey
	success, degraded, unlogged bool
	skip                        bool
	prompt, completion          int64
}

type outcomeKey struct{}

func beginCall(ctx context.Context, capability Capability) (context.Context, *callOutcome) {
	now := time.Now()
	out := &callOutcome{start: now, key: statsKey{hour: now.UTC().Truncate(time.Hour), capability: string(capability)}}
	return context.WithValue(ctx, outcomeKey{}, out), out
}

func (o *callOutcome) addUsage(usage *TokenUsage) {
	if usage != nil {
		o.prompt += int64(usage.PromptTokens)
		o.completion += int64(usage.CompletionTokens)
	}
}

func (w *CallLogWriter) RecordCall(o *callOutcome) {
	if o == nil || o.skip {
		return
	}
	delta := models.AICallStatsHourly{Calls: 1, LatencySumMs: time.Since(o.start).Milliseconds(), PromptTokens: o.prompt, CompletionTokens: o.completion}
	switch {
	case !o.success:
		delta.Failures = 1
	case o.degraded:
		delta.Degraded = 1
	case o.unlogged:
		delta.Unlogged = 1
	}
	w.stats.add(o.key, delta)
}

type callStats struct {
	mu      sync.Mutex
	pending map[statsKey]*models.AICallStatsHourly
}

func (s *callStats) drop(row models.AICallLog) {
	key := statsKey{row.CreatedAt.UTC().Truncate(time.Hour), row.Capability, row.RouteName, row.ProviderName, row.Model}
	s.add(key, models.AICallStatsHourly{Dropped: 1})
}

func (s *callStats) add(k statsKey, d models.AICallStatsHourly) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.pending == nil {
		s.pending = make(map[statsKey]*models.AICallStatsHourly)
	}
	v := s.pending[k]
	if v == nil {
		v = &models.AICallStatsHourly{BucketStart: k.hour, Capability: k.capability, RouteName: k.route, ProviderName: k.provider, Model: k.model}
		s.pending[k] = v
	}
	v.Calls += d.Calls
	v.Failures += d.Failures
	v.Degraded += d.Degraded
	v.LatencySumMs += d.LatencySumMs
	v.PromptTokens += d.PromptTokens
	v.CompletionTokens += d.CompletionTokens
	v.Unlogged += d.Unlogged
	v.Dropped += d.Dropped
}

// 只保留待写增量。交换 map 后释放锁，慢 SQL 不阻塞调用方；失败再并回期间的新增量。
func (s *callStats) flush(db *gorm.DB) {
	s.mu.Lock()
	pending := s.pending
	s.pending = nil
	s.mu.Unlock()
	if len(pending) == 0 {
		return
	}
	rows := make([]*models.AICallStatsHourly, 0, len(pending))
	for _, row := range pending {
		rows = append(rows, row)
	}
	updates := map[string]any{}
	for _, name := range []string{"calls", "failures", "degraded", "latency_sum_ms", "prompt_tokens", "completion_tokens", "unlogged", "dropped"} {
		updates[name] = gorm.Expr("ai_call_stats_hourly." + name + " + EXCLUDED." + name)
	}
	err := db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "bucket_start"}, {Name: "capability"}, {Name: "route_name"}, {Name: "provider_name"}, {Name: "model"}},
		DoUpdates: clause.Assignments(updates),
	}).CreateInBatches(&rows, 500).Error
	if err != nil {
		for key, row := range pending {
			s.add(key, *row)
		}
		logging.Warnf("ai_call_stats_hourly: retrying %d buckets on next flush: %v", len(rows), err)
	}
}
