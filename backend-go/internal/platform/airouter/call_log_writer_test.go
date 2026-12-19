package airouter

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/aisettings"
)

func TestChatHourlyAccounting(t *testing.T) {
	router, db := seedChatFailover(t)
	ctx := t.Context()
	require.NoError(t, aisettings.SaveCallLogSuccessMode(ctx, db, aisettings.SuccessOff))
	client := &fakeProviderClient{responses: map[string]fakeChatReply{}}
	router.RegisterClient(ProviderTypeOpenAICompatible, client)
	ok := fakeChatReply{content: "ok", usage: &TokenUsage{PromptTokens: 2, CompletionTokens: 3}, attempts: []StructuredAttempt{{Stage: StructOutputJSONSchema}}}
	fail := fakeChatReply{err: &ProviderError{Code: "empty_response", Message: "empty", Usage: &TokenUsage{PromptTokens: 1, CompletionTokens: 1}}}
	for i := range 100 {
		client.responses["primary-empty"] = ok
		if i < 5 {
			client.responses["primary-empty"] = fail
		}
		client.responses["backup"] = ok
		if i < 3 {
			client.responses["backup"] = fail
		}
		_, err := router.Chat(ctx, ChatRequest{Operation: "test.accounting", Capability: CapabilitySummary})
		require.Equal(t, i < 3, err != nil)
		if i == 49 {
			callLogs.drain(nil)
		}
	}
	rows := chatCallLogs(t, db)
	require.Len(t, rows, 10)
	var totals models.AICallStatsHourly
	require.NoError(t, db.Model(&models.AICallStatsHourly{}).Select("sum(calls) calls, sum(failures) failures, sum(degraded) degraded, sum(unlogged) unlogged, sum(prompt_tokens) prompt_tokens, sum(completion_tokens) completion_tokens").Scan(&totals).Error)
	require.Equal(t, models.AICallStatsHourly{Calls: 100, Failures: 3, Degraded: 2, Unlogged: 95, PromptTokens: 202, CompletionTokens: 299}, totals)
}

func TestCallLogModesAndShutdown(t *testing.T) {
	db := setupAIRouterTestDB(t)
	ctx := t.Context()
	for _, tc := range []struct {
		mode aisettings.SuccessMode
		want int64
	}{{aisettings.SuccessOff, 0}, {aisettings.SuccessSampled, 10}, {aisettings.SuccessAll, 100}} {
		require.NoError(t, aisettings.SaveCallLogSuccessMode(ctx, db, tc.mode))
		w := newCallLogWriter(db)
		go w.run()
		for range 100 {
			w.Submit(&models.AICallLog{Operation: string(tc.mode), Success: true})
		}
		stopCtx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
		require.NoError(t, w.FlushAndStop(stopCtx))
		cancel()
		var n int64
		require.NoError(t, db.Model(&models.AICallLog{}).Where("operation = ? AND token_usage IS NULL", tc.mode).Count(&n).Error)
		require.Equal(t, tc.want, n)
	}
}

func TestLogLocalFailureDoesNotDoubleCount(t *testing.T) {
	router, db := seedChatFailover(t)
	ctx := t.Context()
	require.NoError(t, aisettings.SaveCallLogSuccessMode(ctx, db, aisettings.SuccessOff))
	router.RegisterClient(ProviderTypeOpenAICompatible, &fakeProviderClient{responses: map[string]fakeChatReply{
		"primary-empty": {content: "ok"},
	}})

	_, err := router.Chat(ctx, ChatRequest{
		Operation:  "test.local_failure_count",
		Capability: CapabilitySummary,
		Messages:   []Message{{Role: "user", Content: "hi"}},
	})
	require.NoError(t, err)
	router.LogLocalFailure(ctx, ChatRequest{
		Operation:  "test.local_failure_count",
		Capability: CapabilitySummary,
	}, LocalFailure{Code: "parse_error", Message: "unparseable"})

	_ = chatCallLogs(t, db)
	var totals models.AICallStatsHourly
	require.NoError(t, db.Model(&models.AICallStatsHourly{}).Select("sum(calls) calls, sum(failures) failures, sum(unlogged) unlogged").Scan(&totals).Error)
	require.Equal(t, int64(1), totals.Calls)
	require.Zero(t, totals.Failures)
	require.Equal(t, int64(1), totals.Unlogged)
}

func TestCallLogSubmitAfterStopCountsDropped(t *testing.T) {
	db := setupAIRouterTestDB(t)
	w := newCallLogWriter(db)
	go w.run()
	stopCtx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	require.NoError(t, w.FlushAndStop(stopCtx))

	w.Submit(&models.AICallLog{Operation: "late", Success: false})
	w.drain(nil)

	var dropped int64
	require.NoError(t, db.Model(&models.AICallStatsHourly{}).Select("sum(dropped)").Scan(&dropped).Error)
	require.Equal(t, int64(1), dropped)
}

func TestSemaphoreWaitCancelDoesNotCount(t *testing.T) {
	t.Run("chat", func(t *testing.T) {
		db := setupAIRouterTestDB(t)
		store := NewStore(db)
		route := seedDefaultSummaryRoute(t, db)
		require.NoError(t, db.Model(&route).Update("max_concurrency", 1).Error)
		seedChatBinding(t, db, &route, "primary", "m1", nil, nil, "", 1)
		router := NewRouterWithStore(store)
		router.RegisterClient(ProviderTypeOpenAICompatible, &fakeProviderClient{responses: map[string]fakeChatReply{
			"primary": {content: "ok"},
		}})
		sem := router.getSemaphore(CapabilitySummary, &models.AIRoute{MaxConcurrency: 1})
		sem <- struct{}{}
		defer router.releaseSem(sem)
		ctx, cancel := context.WithCancel(t.Context())
		cancel()

		_, err := router.Chat(ctx, ChatRequest{Operation: "test.sem_cancel", Capability: CapabilitySummary})
		require.Error(t, err)
		callLogs.drain(nil)

		var totals models.AICallStatsHourly
		require.NoError(t, db.Model(&models.AICallStatsHourly{}).Select("sum(calls) calls, sum(failures) failures").Scan(&totals).Error)
		require.Zero(t, totals.Calls)
		require.Zero(t, totals.Failures)
	})

	t.Run("embed", func(t *testing.T) {
		db := setupAIRouterTestDB(t)
		store := NewStore(db)
		setupEmbedRoute(t, store, "m1")
		require.NoError(t, db.Model(&models.AIRoute{}).Where("capability = ?", string(CapabilityEmbedding)).Update("max_concurrency", 1).Error)
		router := NewRouterWithStore(store)
		router.RegisterClient(ProviderTypeOpenAICompatible, &fakeProviderClient{responses: map[string]fakeChatReply{
			"emb-vendor": {embedUsage: &TokenUsage{PromptTokens: 1, TotalTokens: 1}},
		}})
		sem := router.getSemaphore(CapabilityEmbedding, &models.AIRoute{MaxConcurrency: 1})
		sem <- struct{}{}
		defer router.releaseSem(sem)
		ctx, cancel := context.WithCancel(t.Context())
		cancel()

		_, err := router.Embed(ctx, EmbeddingRequest{
			Input:     []string{"hello"},
			Operation: "test.sem_cancel",
		}, CapabilityEmbedding)
		require.Error(t, err)
		callLogs.drain(nil)

		var totals models.AICallStatsHourly
		require.NoError(t, db.Model(&models.AICallStatsHourly{}).Select("sum(calls) calls, sum(failures) failures").Scan(&totals).Error)
		require.Zero(t, totals.Calls)
		require.Zero(t, totals.Failures)
	})
}

func TestDataEnrichmentSuccessAlwaysLoggedInOffMode(t *testing.T) {
	router, db := seedChatFailover(t)
	ctx := t.Context()
	require.NoError(t, aisettings.SaveCallLogSuccessMode(ctx, db, aisettings.SuccessOff))
	router.RegisterClient(ProviderTypeOpenAICompatible, &fakeProviderClient{responses: map[string]fakeChatReply{
		"primary-empty": {content: "ok", usage: &TokenUsage{PromptTokens: 2, CompletionTokens: 3}},
	}})

	_, err := router.Chat(ctx, ChatRequest{
		Operation:  "data_enrichment.board_synthesize",
		Capability: CapabilitySummary,
		Messages:   []Message{{Role: "user", Content: "summarize"}},
	})
	require.NoError(t, err)

	rows := chatCallLogs(t, db)
	require.Len(t, rows, 1)
	require.Equal(t, "data_enrichment.board_synthesize", rows[0].Operation)
	require.True(t, rows[0].Success)
	require.NotEmpty(t, rows[0].Prompt)
	require.NotEmpty(t, rows[0].ResponseSnippet)
	var stats models.AICallStatsHourly
	require.NoError(t, db.Model(&models.AICallStatsHourly{}).Select("sum(calls) calls, sum(degraded) degraded, sum(unlogged) unlogged").Scan(&stats).Error)
	require.Equal(t, int64(1), stats.Calls)
	require.Zero(t, stats.Degraded)
	require.Zero(t, stats.Unlogged)
}

func TestCallLogQueueFullAndInsertFailure(t *testing.T) {
	db := setupAIRouterTestDB(t)
	w := newCallLogWriter(db)
	w.ch = make(chan models.AICallLog, 1)
	w.Submit(&models.AICallLog{})
	done := make(chan struct{})
	go func() { w.Submit(&models.AICallLog{}); close(done) }()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("Submit blocked")
	}
	require.NoError(t, db.Migrator().DropTable(&models.AICallLog{}))
	w.drain(nil)
	w.drain(nil)
	var dropped int64
	require.NoError(t, db.Model(&models.AICallStatsHourly{}).Select("sum(dropped)").Scan(&dropped).Error)
	require.Equal(t, int64(2), dropped)
}
