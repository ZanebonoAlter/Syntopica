package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"syntopica-backend/internal/platform/airouter"
)

// trapSectionEmbed seams replace sectionEmbedSleep with a recorder (no real
// sleeping) and restores both package-level seams on cleanup.
func trapSectionEmbed(t *testing.T, sleep func(ctx context.Context, d time.Duration) error) *[]time.Duration {
	t.Helper()
	origSleep := sectionEmbedSleep
	origBackoffs := sectionEmbedRetryBackoffs
	waits := &[]time.Duration{}
	sectionEmbedSleep = func(ctx context.Context, d time.Duration) error {
		*waits = append(*waits, d)
		if sleep != nil {
			return sleep(ctx, d)
		}
		return ctx.Err()
	}
	t.Cleanup(func() {
		sectionEmbedSleep = origSleep
		sectionEmbedRetryBackoffs = origBackoffs
	})
	return waits
}

func embedResultWith(n int) *airouter.EmbeddingResult {
	vecs := make([][]float64, n)
	for i := range vecs {
		vecs[i] = []float64{float64(i), 1}
	}
	return &airouter.EmbeddingResult{Embeddings: vecs, Model: "test-embed"}
}

func retryableProviderError(msg string) error {
	return &airouter.ProviderError{Message: msg, Code: "connection_error", Retryable: true}
}

func assertWaits(t *testing.T, got *[]time.Duration, want ...time.Duration) {
	t.Helper()
	if len(*got) != len(want) {
		t.Fatalf("wait count = %d (%v), want %d (%v)", len(*got), *got, len(want), want)
	}
	for i := range want {
		if (*got)[i] != want[i] {
			t.Fatalf("wait[%d] = %v, want %v (all waits: %v)", i, (*got)[i], want[i], *got)
		}
	}
}

func newEmbedStub(calls *int, fn func(call int) (*airouter.EmbeddingResult, error)) embedFunc {
	return func(_ context.Context, _ airouter.EmbeddingRequest, cap airouter.Capability) (*airouter.EmbeddingResult, error) {
		if cap != airouter.CapabilityEmbedding {
			return nil, errors.New("unexpected capability")
		}
		*calls++
		return fn(*calls)
	}
}

func testEmbedRequest() airouter.EmbeddingRequest {
	return airouter.EmbeddingRequest{
		Input:     []string{"section-a", "section-b"},
		Operation: "section.embedding",
		Metadata:  map[string]any{"operation": "daily_report_section_embedding", "board_id": uint(7)},
	}
}

func TestSectionEmbed_FirstAttemptSuccess(t *testing.T) {
	waits := trapSectionEmbed(t, nil)
	calls := 0
	var gotReq airouter.EmbeddingRequest
	embed := func(_ context.Context, req airouter.EmbeddingRequest, _ airouter.Capability) (*airouter.EmbeddingResult, error) {
		calls++
		gotReq = req
		return embedResultWith(2), nil
	}

	result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result == nil || result.Model != "test-embed" || len(result.Embeddings) != 2 {
		t.Fatalf("unexpected result: %+v", result)
	}
	if attempts != 1 || calls != 1 {
		t.Fatalf("attempts = %d, calls = %d, want 1/1", attempts, calls)
	}
	assertWaits(t, waits)
	if len(gotReq.Input) != 2 || gotReq.Operation != "section.embedding" {
		t.Fatalf("request not forwarded intact: %+v", gotReq)
	}
}

func TestSectionEmbed_RetryableFailureThenSuccess(t *testing.T) {
	waits := trapSectionEmbed(t, nil)
	calls := 0
	embed := newEmbedStub(&calls, func(call int) (*airouter.EmbeddingResult, error) {
		if call == 1 {
			return nil, retryableProviderError("connection reset by peer")
		}
		return embedResultWith(2), nil
	})

	result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result == nil || len(result.Embeddings) != 2 {
		t.Fatalf("unexpected result: %+v", result)
	}
	if attempts != 2 || calls != 2 {
		t.Fatalf("attempts = %d, calls = %d, want 2/2", attempts, calls)
	}
	assertWaits(t, waits, 2*time.Second)
}

func TestSectionEmbed_NonRetryableFailure(t *testing.T) {
	t.Run("plain error", func(t *testing.T) {
		waits := trapSectionEmbed(t, nil)
		calls := 0
		plainErr := errors.New("no route binding configured")
		embed := newEmbedStub(&calls, func(int) (*airouter.EmbeddingResult, error) {
			return nil, plainErr
		})

		result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
		if result != nil {
			t.Fatalf("result = %+v, want nil", result)
		}
		if attempts != 1 || calls != 1 {
			t.Fatalf("attempts = %d, calls = %d, want 1/1", attempts, calls)
		}
		if !errors.Is(err, plainErr) {
			t.Fatalf("err = %v, want %v", err, plainErr)
		}
		assertWaits(t, waits)
	})

	t.Run("provider error not retryable", func(t *testing.T) {
		waits := trapSectionEmbed(t, nil)
		calls := 0
		providerErr := &airouter.ProviderError{Message: "unsupported provider", Code: "unsupported", Retryable: false}
		embed := newEmbedStub(&calls, func(int) (*airouter.EmbeddingResult, error) {
			return nil, providerErr
		})

		result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
		if result != nil {
			t.Fatalf("result = %+v, want nil", result)
		}
		if attempts != 1 || calls != 1 {
			t.Fatalf("attempts = %d, calls = %d, want 1/1", attempts, calls)
		}
		var got *airouter.ProviderError
		if !errors.As(err, &got) || got.Code != "unsupported" {
			t.Fatalf("err = %v, want ProviderError code=unsupported", err)
		}
		assertWaits(t, waits)
	})
}

func TestSectionEmbed_RetryableExhausted(t *testing.T) {
	waits := trapSectionEmbed(t, nil)
	calls := 0
	errs := []error{
		retryableProviderError("attempt-1"),
		retryableProviderError("attempt-2"),
		retryableProviderError("attempt-3"),
	}
	embed := newEmbedStub(&calls, func(call int) (*airouter.EmbeddingResult, error) {
		return nil, errs[call-1]
	})

	result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
	if result != nil {
		t.Fatalf("result = %+v, want nil", result)
	}
	if attempts != 3 || calls != 3 {
		t.Fatalf("attempts = %d, calls = %d, want 3/3", attempts, calls)
	}
	if !errors.Is(err, errs[2]) {
		t.Fatalf("err = %v, want last error %v", err, errs[2])
	}
	assertWaits(t, waits, 2*time.Second, 6*time.Second)
}

func TestSectionEmbed_ShortResultRetried(t *testing.T) {
	t.Run("short result then success", func(t *testing.T) {
		waits := trapSectionEmbed(t, nil)
		calls := 0
		embed := newEmbedStub(&calls, func(call int) (*airouter.EmbeddingResult, error) {
			if call == 1 {
				return embedResultWith(1), nil
			}
			return embedResultWith(2), nil
		})

		result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if result == nil || len(result.Embeddings) != 2 {
			t.Fatalf("unexpected result: %+v", result)
		}
		if attempts != 2 || calls != 2 {
			t.Fatalf("attempts = %d, calls = %d, want 2/2", attempts, calls)
		}
		assertWaits(t, waits, 2*time.Second)
	})

	t.Run("nil result with nil error does not panic and retries", func(t *testing.T) {
		waits := trapSectionEmbed(t, nil)
		calls := 0
		embed := newEmbedStub(&calls, func(call int) (*airouter.EmbeddingResult, error) {
			if call == 1 {
				return nil, nil
			}
			return embedResultWith(2), nil
		})

		result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if result == nil || len(result.Embeddings) != 2 {
			t.Fatalf("unexpected result: %+v", result)
		}
		if attempts != 2 || calls != 2 {
			t.Fatalf("attempts = %d, calls = %d, want 2/2", attempts, calls)
		}
		assertWaits(t, waits, 2*time.Second)
	})

	t.Run("short result exhausted", func(t *testing.T) {
		waits := trapSectionEmbed(t, nil)
		calls := 0
		embed := newEmbedStub(&calls, func(int) (*airouter.EmbeddingResult, error) {
			return embedResultWith(1), nil
		})

		result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
		if result != nil {
			t.Fatalf("result = %+v, want nil", result)
		}
		if attempts != 3 || calls != 3 {
			t.Fatalf("attempts = %d, calls = %d, want 3/3", attempts, calls)
		}
		if !errors.Is(err, errShortEmbedResult) {
			t.Fatalf("err = %v, want errShortEmbedResult", err)
		}
		if !strings.Contains(err.Error(), "got 1 want 2") {
			t.Fatalf("err = %q, want it to report got/want counts", err.Error())
		}
		assertWaits(t, waits, 2*time.Second, 6*time.Second)
	})
}

func TestSectionEmbed_CancelDuringWait(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	waits := trapSectionEmbed(t, func(ctx context.Context, _ time.Duration) error {
		cancel()
		return ctx.Err()
	})
	calls := 0
	embed := newEmbedStub(&calls, func(int) (*airouter.EmbeddingResult, error) {
		return nil, retryableProviderError("connection reset by peer")
	})

	result, attempts, err := embedSectionTexts(ctx, embed, testEmbedRequest(), 2)
	if result != nil {
		t.Fatalf("result = %+v, want nil", result)
	}
	if attempts != 1 || calls != 1 {
		t.Fatalf("attempts = %d, calls = %d, want 1/1 (must not call again after cancel)", attempts, calls)
	}
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context.Canceled", err)
	}
	assertWaits(t, waits, 2*time.Second)
}

func TestSectionEmbed_RetryableErrorTraversal(t *testing.T) {
	nonRetryable := func() error {
		return &airouter.ProviderError{Message: "unsupported provider", Code: "unsupported", Retryable: false}
	}
	wrappedNonRetryable := func() error {
		return fmt.Errorf("%s: %w", "vendor-a", nonRetryable())
	}
	wrappedRetryable := func() error {
		return fmt.Errorf("%s: %w", "vendor-b", retryableProviderError("connection reset by peer"))
	}

	t.Run("fmt %w wrapped retryable error retries", func(t *testing.T) {
		waits := trapSectionEmbed(t, nil)
		calls := 0
		embed := newEmbedStub(&calls, func(call int) (*airouter.EmbeddingResult, error) {
			if call == 1 {
				return nil, fmt.Errorf("%s: %w", "vendor-a", retryableProviderError("connection reset by peer"))
			}
			return embedResultWith(2), nil
		})

		result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if result == nil || len(result.Embeddings) != 2 {
			t.Fatalf("unexpected result: %+v", result)
		}
		if attempts != 2 || calls != 2 {
			t.Fatalf("attempts = %d, calls = %d, want 2/2", attempts, calls)
		}
		assertWaits(t, waits, 2*time.Second)
	})

	t.Run("join with plain error and wrapped retryable retries", func(t *testing.T) {
		waits := trapSectionEmbed(t, nil)
		calls := 0
		embed := newEmbedStub(&calls, func(call int) (*airouter.EmbeddingResult, error) {
			if call == 1 {
				return nil, errors.Join(errors.New("route lookups failed"), wrappedRetryable())
			}
			return embedResultWith(2), nil
		})

		result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if result == nil || len(result.Embeddings) != 2 {
			t.Fatalf("unexpected result: %+v", result)
		}
		if attempts != 2 || calls != 2 {
			t.Fatalf("attempts = %d, calls = %d, want 2/2", attempts, calls)
		}
		assertWaits(t, waits, 2*time.Second)
	})

	t.Run("join non-retryable first then retryable retries", func(t *testing.T) {
		waits := trapSectionEmbed(t, nil)
		calls := 0
		embed := newEmbedStub(&calls, func(call int) (*airouter.EmbeddingResult, error) {
			if call == 1 {
				return nil, errors.Join(wrappedNonRetryable(), wrappedRetryable())
			}
			return embedResultWith(2), nil
		})

		result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if result == nil || len(result.Embeddings) != 2 {
			t.Fatalf("unexpected result: %+v", result)
		}
		if attempts != 2 || calls != 2 {
			t.Fatalf("attempts = %d, calls = %d, want 2/2", attempts, calls)
		}
		assertWaits(t, waits, 2*time.Second)
	})

	t.Run("join all non-retryable does not retry", func(t *testing.T) {
		waits := trapSectionEmbed(t, nil)
		calls := 0
		embed := newEmbedStub(&calls, func(int) (*airouter.EmbeddingResult, error) {
			return nil, errors.Join(wrappedNonRetryable(), errors.New("plain"))
		})

		result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
		if result != nil {
			t.Fatalf("result = %+v, want nil", result)
		}
		if attempts != 1 || calls != 1 {
			t.Fatalf("attempts = %d, calls = %d, want 1/1", attempts, calls)
		}
		if err == nil {
			t.Fatalf("err = nil, want joined error")
		}
		assertWaits(t, waits)
	})

	t.Run("no_response provider error retries", func(t *testing.T) {
		waits := trapSectionEmbed(t, nil)
		calls := 0
		embed := newEmbedStub(&calls, func(call int) (*airouter.EmbeddingResult, error) {
			if call == 1 {
				return nil, &airouter.ProviderError{Message: "no embeddings in response", Code: "no_response", Retryable: false}
			}
			return embedResultWith(2), nil
		})

		result, attempts, err := embedSectionTexts(context.Background(), embed, testEmbedRequest(), 2)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if result == nil || len(result.Embeddings) != 2 {
			t.Fatalf("unexpected result: %+v", result)
		}
		if attempts != 2 || calls != 2 {
			t.Fatalf("attempts = %d, calls = %d, want 2/2", attempts, calls)
		}
		assertWaits(t, waits, 2*time.Second)
	})
}

func TestSectionEmbedSleep_HonorsContextCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	start := time.Now()
	err := sectionEmbedSleep(ctx, time.Hour)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context.Canceled", err)
	}
	if elapsed := time.Since(start); elapsed > time.Second {
		t.Fatalf("sleep took %v, want immediate cancellation", elapsed)
	}

	if err := sectionEmbedSleep(context.Background(), time.Millisecond); err != nil {
		t.Fatalf("short sleep err = %v, want nil", err)
	}
}
