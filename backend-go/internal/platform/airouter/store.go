package airouter

import (
	"context"
	"encoding/json"
	"errors"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/trace"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/tracing"
)

type Capability string

const (
	CapabilitySummary       Capability = "summary"
	CapabilityTopicTagging  Capability = "topic_tagging"
	CapabilityDigestPolish  Capability = "digest_polish"
	CapabilityOpenNotebook  Capability = "open_notebook"
	CapabilityEmbedding     Capability = "embedding"
	CapabilityFeedDiscovery Capability = "feed_discovery"
	// CapabilityAIDetection 是第七类 capability（add-ai-generated-article-detection design D5）：
	// 驱动文章级「AI 生成疑似度」判定。它必须独立成类——路由按 capability 解析
	// （见 store_vendor.go LoadRouteWithModels），复用 topic_tagging 会让判定共用
	// 打标的模型与并发配额，而判定要求绑小模型、不与打标抢位。
	CapabilityAIDetection        Capability = "ai_detection"
	DefaultRouteName             string     = "default"
	ProviderTypeOpenAICompatible string     = "openai_compatible"
	ProviderTypeOllama           string     = "ollama"
)

var (
	ErrRouteNotFound = errors.New("ai route not found")
	ErrNoProviders   = errors.New("ai route has no enabled providers")
)

type Store struct {
	db *gorm.DB
}

func NewStore(db *gorm.DB) *Store {
	if db == nil {
		db = database.DB
	}
	return &Store{db: db}
}

func (s *Store) LogCall(ctx context.Context, logEntry *models.AICallLog) {
	ctx, span := otel.Tracer(tracing.ServiceName).Start(ctx, "Store.LogCall")
	defer span.End()
	if logEntry == nil {
		return
	}
	if spanCtx := trace.SpanContextFromContext(ctx); spanCtx.HasTraceID() {
		logEntry.TraceID = spanCtx.TraceID().String()
	}
	filtered := false
	if s.db != nil {
		filtered = callLogs.Submit(logEntry)
	}
	if out, ok := ctx.Value(outcomeKey{}).(*callOutcome); ok {
		out.key.route, out.key.provider, out.key.model = logEntry.RouteName, logEntry.ProviderName, logEntry.Model
		out.success, out.degraded, out.unlogged = logEntry.Success, logEntry.MustLog, filtered
	}
}

// SaveEmbeddingCache persists one embedding result with ON CONFLICT DO NOTHING
// semantics: a concurrent writer that raced us to the same cache_key wins and
// our row is silently dropped. Cache writes are best-effort by design.
func (s *Store) SaveEmbeddingCache(_ context.Context, rec *models.AIEmbeddingCache) error {
	if s.db == nil || rec == nil {
		return nil
	}
	return s.db.Clauses(clause.OnConflict{DoNothing: true}).Create(rec).Error
}

// LookupEmbeddingCache fetches a cached embedding by cache_key. Returns
// (nil, nil) on miss or when no DB is configured.
func (s *Store) LookupEmbeddingCache(_ context.Context, key string) (*models.AIEmbeddingCache, error) {
	if s.db == nil {
		return nil, nil
	}
	var rec models.AIEmbeddingCache
	err := s.db.Where("cache_key = ?", key).First(&rec).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &rec, nil
}

// LookupEmbeddingCacheBatch fetches cached embeddings for a set of cache_keys
// in one query (WHERE cache_key IN). Returns a map keyed by cache_key; keys
// not present in the map are misses. Empty/nil keys return an empty map.
func (s *Store) LookupEmbeddingCacheBatch(_ context.Context, keys []string) (map[string]*models.AIEmbeddingCache, error) {
	out := make(map[string]*models.AIEmbeddingCache, len(keys))
	if s.db == nil || len(keys) == 0 {
		return out, nil
	}
	var recs []models.AIEmbeddingCache
	if err := s.db.Where("cache_key IN ?", keys).Find(&recs).Error; err != nil {
		return nil, err
	}
	for i := range recs {
		out[recs[i].CacheKey] = &recs[i]
	}
	return out, nil
}

// SaveEmbeddingCacheBatch persists multiple embedding cache rows in batches
// with ON CONFLICT DO NOTHING semantics (same as SaveEmbeddingCache).
func (s *Store) SaveEmbeddingCacheBatch(_ context.Context, recs []*models.AIEmbeddingCache) error {
	if s.db == nil || len(recs) == 0 {
		return nil
	}
	return s.db.Clauses(clause.OnConflict{DoNothing: true}).CreateInBatches(recs, 100).Error
}

func encodeMeta(v any) string {
	if v == nil {
		return ""
	}
	data, err := json.Marshal(v)
	if err != nil {
		return ""
	}
	return string(data)
}
