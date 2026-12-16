package airouter

import (
	"context"
	"errors"
	"maps"
)

// Stable business-level retry reason codes. Callers may return their own
// stable codes from Decode; an empty reason is normalised to RetryParseError.
const (
	RetryChatError        = "chat_error"
	RetryParseError       = "parse_error"
	RetryInvalidStructure = "invalid_structure"
)

// ChatCaller is the minimal Chat surface DoChat needs. Production callers pass
// the Router so every attempt is still routed, audited (ai_call_logs) and
// subject to provider fallback.
type ChatCaller interface {
	Chat(ctx context.Context, req ChatRequest) (*ChatResult, error)
}

// RetryAttempt records one failed business-level attempt.
type RetryAttempt struct {
	N      int         // 1-based attempt number
	Result *ChatResult // non-nil when Chat succeeded but Decode failed
	Reason string      // stable reason code
	Err    error       // raw error, never nil
}

// RetryOptions configures DoChat. Decode is required; Rewrite is only called
// for attempts after the first and receives the previous failure.
type RetryOptions[T any] struct {
	MaxAttempts   int
	WrapChatError func(error) error // optional; wraps transport errors before recording/returning them
	Decode        func(res *ChatResult, attempt int) (value T, reason string, err error)
	Rewrite       func(base ChatRequest, prev RetryAttempt) ChatRequest // nil = resend base
}

// RetryOutcome reports how DoChat finished. On success Value/Chat hold the
// accepted attempt; on exhaustion Value is the zero value and Chat is the last
// successful ChatResult (or nil when every Chat call failed).
type RetryOutcome[T any] struct {
	Value        T
	Chat         *ChatResult
	Attempts     int
	FirstFailure *RetryAttempt
	LastFailure  *RetryAttempt
}

// DoChat runs at most MaxAttempts business-level attempts of the same Chat
// request. Each attempt calls chat.Chat exactly once; Rewrite (when set) can
// change the request for retries, while the first attempt always sends base
// verbatim. Decode receives each successful ChatResult and returns a parsed
// value or a failure with a stable reason code (empty normalises to
// RetryParseError). The helper never logs, writes to the database, sleeps, or
// calls Embed; auditing stays with the injected ChatCaller.
func DoChat[T any](ctx context.Context, chat ChatCaller, base ChatRequest, opts RetryOptions[T]) (RetryOutcome[T], error) {
	var outcome RetryOutcome[T]
	if opts.Decode == nil {
		return outcome, errors.New("airouter: DoChat requires a Decode function")
	}
	maxAttempts := opts.MaxAttempts
	if maxAttempts <= 0 {
		maxAttempts = 1
	}

	recordFailure := func(fail RetryAttempt) {
		if outcome.FirstFailure == nil {
			first := fail
			outcome.FirstFailure = &first
		}
		last := fail
		outcome.LastFailure = &last
	}

	var lastChat *ChatResult
	var prevFailure RetryAttempt

	for attempt := 1; attempt <= maxAttempts; attempt++ {
		req := base
		req.Messages = append([]Message(nil), base.Messages...)
		req.Metadata = maps.Clone(base.Metadata)
		if attempt > 1 && opts.Rewrite != nil {
			req = opts.Rewrite(req, prevFailure)
		}

		res, err := chat.Chat(ctx, req)
		if err != nil {
			if opts.WrapChatError != nil {
				err = opts.WrapChatError(err)
			}
			fail := RetryAttempt{N: attempt, Reason: RetryChatError, Err: err}
			recordFailure(fail)
			prevFailure = fail
			continue
		}

		lastChat = res
		value, reason, decodeErr := opts.Decode(res, attempt)
		if decodeErr == nil {
			outcome.Value = value
			outcome.Chat = res
			outcome.Attempts = attempt
			return outcome, nil
		}
		if reason == "" {
			reason = RetryParseError
		}
		fail := RetryAttempt{N: attempt, Result: res, Reason: reason, Err: decodeErr}
		recordFailure(fail)
		prevFailure = fail
	}

	outcome.Chat = lastChat
	outcome.Attempts = maxAttempts
	return outcome, outcome.LastFailure.Err
}
