package service

import (
	"context"
	"errors"
	"fmt"
	"time"

	"syntopica-backend/internal/platform/airouter"
)

// errShortEmbedResult marks a response that "succeeded" but returned fewer
// vectors than inputs. Left untreated it would silently leave the tail sections
// without embeddings, and lane assignment has no non-vector fallback — so a
// short result is treated as a retryable failure rather than success.
var errShortEmbedResult = errors.New("embedding result shorter than input")

// sectionEmbedRetryBackoffs is the wait before each retry; its length is the
// retry budget (2 waits → at most 3 attempts). Section embeddings are the only
// input to lane assignment, so a brief provider blip is worth a few extra
// seconds; keeping it bounded avoids one dead provider stalling a whole night
// of board generation.
var sectionEmbedRetryBackoffs = []time.Duration{2 * time.Second, 6 * time.Second}

// sectionEmbedSleep is a package-level seam so tests can observe waits without
// sleeping. Cancellation wins over the timer so a cancelled generation stops
// immediately instead of making another provider call.
var sectionEmbedSleep = func(ctx context.Context, d time.Duration) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(d):
		return nil
	}
}

// embedSectionTexts calls embed for req and retries transient failures
// (ProviderError.Retryable or a short result) according to
// sectionEmbedRetryBackoffs. It returns the successful result, the number of
// attempts made, and the terminal error (nil on success).
func embedSectionTexts(
	ctx context.Context,
	embed embedFunc,
	req airouter.EmbeddingRequest,
	want int,
) (result *airouter.EmbeddingResult, attempts int, err error) {
	for {
		attempts++
		res, callErr := embed(ctx, req, airouter.CapabilityEmbedding)
		if callErr == nil && res != nil && len(res.Embeddings) >= want {
			return res, attempts, nil
		}
		if callErr == nil {
			got := 0
			if res != nil {
				got = len(res.Embeddings)
			}
			callErr = fmt.Errorf("%w: got %d want %d", errShortEmbedResult, got, want)
		}
		if !isRetryableEmbedErr(callErr) {
			return nil, attempts, callErr
		}
		if attempts > len(sectionEmbedRetryBackoffs) {
			return nil, attempts, callErr
		}
		if sleepErr := sectionEmbedSleep(ctx, sectionEmbedRetryBackoffs[attempts-1]); sleepErr != nil {
			return nil, attempts, sleepErr
		}
	}
}

// isRetryableEmbedErr reports whether err is worth retrying: a provider error
// flagged Retryable (network reset/timeout/rate limit), a provider that
// answers 200 with an empty embedding payload, or a short embedding result.
//
// The empty-payload case is labeled no_response with Retryable=false by
// airouter; for a batch of non-empty section texts an empty vector list can
// only be a transient server-side fault, so this step treats it as retryable
// (local to this helper — airouter's flags stay untouched).
//
// errors.As/Is see through airouter's %w wrapping. errors.Join across bindings
// needs a recursive walk: errors.As stops at the first *ProviderError in the
// tree, so a non-retryable first binding would otherwise mask a retryable one.
func isRetryableEmbedErr(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, errShortEmbedResult) {
		return true
	}
	var providerErr *airouter.ProviderError
	if errors.As(err, &providerErr) && providerErr != nil && (providerErr.Retryable || providerErr.Code == "no_response") {
		return true
	}
	switch u := err.(type) {
	case interface{ Unwrap() []error }:
		for _, child := range u.Unwrap() {
			if isRetryableEmbedErr(child) {
				return true
			}
		}
	case interface{ Unwrap() error }:
		if child := u.Unwrap(); child != nil {
			return isRetryableEmbedErr(child)
		}
	}
	return false
}
