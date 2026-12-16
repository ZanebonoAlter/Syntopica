package airouter

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

type retryTestChatCaller struct {
	calls []ChatRequest
	fn    func(attempt int, req ChatRequest) (*ChatResult, error)
}

func (f *retryTestChatCaller) Chat(_ context.Context, req ChatRequest) (*ChatResult, error) {
	f.calls = append(f.calls, req)
	return f.fn(len(f.calls), req)
}

func retryTestFloatPtr(v float64) *float64 { return &v }
func retryTestIntPtr(v int) *int           { return &v }

func retryTestBaseRequest() ChatRequest {
	return ChatRequest{
		Capability:    CapabilitySummary,
		Operation:     "data_enrichment.test_retry",
		SessionID:     "retry-test-sess",
		Messages:      []Message{{Role: "system", Content: "sys"}, {Role: "user", Content: "hello"}},
		Temperature:   retryTestFloatPtr(0.3),
		MaxTokens:     retryTestIntPtr(512),
		Metadata:      map[string]any{"k": "v"},
		JSONMode:      true,
		JSONSchema:    &JSONSchema{Type: "object"},
		ThinkingLevel: "medium",
	}
}

func assertRetrySameNonMessageFields(t *testing.T, got, want ChatRequest) {
	t.Helper()
	g := got
	g.Messages = nil
	w := want
	w.Messages = nil
	if !reflect.DeepEqual(g, w) {
		t.Fatalf("non-message request fields changed:\n got: %+v\nwant: %+v", g, w)
	}
}

func TestDoChat_FirstAttemptSuccess(t *testing.T) {
	base := retryTestBaseRequest()
	wantRes := &ChatResult{
		Content:      "ok",
		Usage:        &TokenUsage{PromptTokens: 3, CompletionTokens: 4, TotalTokens: 7},
		FinishReason: "stop",
	}
	fake := &retryTestChatCaller{fn: func(_ int, _ ChatRequest) (*ChatResult, error) {
		return wantRes, nil
	}}
	decodeCalls := 0
	outcome, err := DoChat(context.Background(), fake, base, RetryOptions[string]{
		MaxAttempts: 2,
		Decode: func(res *ChatResult, attempt int) (string, string, error) {
			decodeCalls++
			if res != wantRes || attempt != 1 {
				t.Fatalf("decode got res=%p attempt=%d", res, attempt)
			}
			return "value-1", "", nil
		},
	})
	if err != nil {
		t.Fatalf("first-attempt success must not error: %v", err)
	}
	if len(fake.calls) != 1 || decodeCalls != 1 {
		t.Fatalf("want exactly 1 chat call and 1 decode call, got chat=%d decode=%d", len(fake.calls), decodeCalls)
	}
	if outcome.Value != "value-1" || outcome.Chat != wantRes || outcome.Attempts != 1 {
		t.Fatalf("unexpected outcome: %+v", outcome)
	}
	if outcome.Chat.Usage == nil || outcome.Chat.Usage.TotalTokens != 7 || outcome.Chat.FinishReason != "stop" {
		t.Fatalf("successful ChatResult must be preserved: %+v", outcome.Chat)
	}
	if outcome.FirstFailure != nil || outcome.LastFailure != nil {
		t.Fatalf("first-attempt success must have no failures: %+v", outcome)
	}
	if !reflect.DeepEqual(fake.calls[0], base) {
		t.Fatalf("first attempt must send base verbatim:\n got: %+v\nwant: %+v", fake.calls[0], base)
	}
}

func TestDoChat_ChatErrorThenRetrySucceeds(t *testing.T) {
	base := retryTestBaseRequest()
	origMessages := append([]Message(nil), base.Messages...)
	errBoom := errors.New("transport boom")
	res2 := &ChatResult{Content: "ok-2"}
	fake := &retryTestChatCaller{fn: func(attempt int, _ ChatRequest) (*ChatResult, error) {
		if attempt == 1 {
			return nil, errBoom
		}
		return res2, nil
	}}

	rewriteCalls := 0
	var prevSeen RetryAttempt
	decodeAttempts := []int{}
	outcome, err := DoChat(context.Background(), fake, base, RetryOptions[string]{
		MaxAttempts: 2,
		Rewrite: func(req ChatRequest, prev RetryAttempt) ChatRequest {
			rewriteCalls++
			prevSeen = prev
			req.Messages[0].Content = "sys-retry"
			req.Messages = append(req.Messages, Message{Role: "user", Content: "correction: " + prev.Err.Error()})
			return req
		},
		Decode: func(_ *ChatResult, attempt int) (string, string, error) {
			decodeAttempts = append(decodeAttempts, attempt)
			return "value-2", "", nil
		},
	})
	if err != nil {
		t.Fatalf("retry must recover: %v", err)
	}
	if len(fake.calls) != 2 {
		t.Fatalf("want exactly 2 chat calls, got %d", len(fake.calls))
	}
	if rewriteCalls != 1 {
		t.Fatalf("Rewrite must run only for retry attempts, got %d calls", rewriteCalls)
	}
	if prevSeen.N != 1 || prevSeen.Reason != RetryChatError || !errors.Is(prevSeen.Err, errBoom) {
		t.Fatalf("Rewrite prev failure wrong: %+v", prevSeen)
	}
	if prevSeen.Result != nil {
		t.Fatalf("chat failure must not carry a Result: %+v", prevSeen)
	}
	if !reflect.DeepEqual(base.Messages, origMessages) {
		t.Fatalf("base.Messages must not be mutated by Rewrite: got %+v want %+v", base.Messages, origMessages)
	}
	if !reflect.DeepEqual(decodeAttempts, []int{2}) {
		t.Fatalf("Decode must be skipped on chat failure and run on attempt 2: %v", decodeAttempts)
	}
	if outcome.Value != "value-2" || outcome.Chat != res2 || outcome.Attempts != 2 {
		t.Fatalf("unexpected outcome: %+v", outcome)
	}
	if outcome.FirstFailure == nil || outcome.FirstFailure.N != 1 || outcome.FirstFailure.Reason != RetryChatError || !errors.Is(outcome.FirstFailure.Err, errBoom) {
		t.Fatalf("FirstFailure wrong: %+v", outcome.FirstFailure)
	}
	// First attempt is verbatim base; retry keeps all non-message fields and
	// only carries the rewritten messages.
	if !reflect.DeepEqual(fake.calls[0], base) {
		t.Fatalf("first attempt must send base verbatim: %+v", fake.calls[0])
	}
	assertRetrySameNonMessageFields(t, fake.calls[1], base)
	if len(fake.calls[1].Messages) != 3 ||
		fake.calls[1].Messages[0].Content != "sys-retry" ||
		fake.calls[1].Messages[2].Content != "correction: transport boom" {
		t.Fatalf("rewritten messages wrong: %+v", fake.calls[1].Messages)
	}
}

func TestDoChat_DecodeErrorThenRetrySucceeds(t *testing.T) {
	t.Run("custom reason and Result preserved", func(t *testing.T) {
		base := retryTestBaseRequest()
		res1 := &ChatResult{
			Content:      "bad",
			Usage:        &TokenUsage{PromptTokens: 1, CompletionTokens: 2, TotalTokens: 3},
			FinishReason: "length",
		}
		res2 := &ChatResult{Content: "good"}
		errInvalid := errors.New("invalid structure")
		fake := &retryTestChatCaller{fn: func(attempt int, _ ChatRequest) (*ChatResult, error) {
			if attempt == 1 {
				return res1, nil
			}
			return res2, nil
		}}
		decodeAttempts := []int{}
		outcome, err := DoChat(context.Background(), fake, base, RetryOptions[string]{
			MaxAttempts: 2,
			Decode: func(_ *ChatResult, attempt int) (string, string, error) {
				decodeAttempts = append(decodeAttempts, attempt)
				if attempt == 1 {
					return "", RetryInvalidStructure, errInvalid
				}
				return "value-2", "", nil
			},
		})
		if err != nil {
			t.Fatalf("retry must recover: %v", err)
		}
		if len(fake.calls) != 2 || !reflect.DeepEqual(decodeAttempts, []int{1, 2}) {
			t.Fatalf("want 2 chat/decode attempts, chat=%d decode=%v", len(fake.calls), decodeAttempts)
		}
		if outcome.Value != "value-2" || outcome.Chat != res2 || outcome.Attempts != 2 {
			t.Fatalf("unexpected outcome: %+v", outcome)
		}
		if outcome.FirstFailure == nil {
			t.Fatal("FirstFailure must be recorded")
		}
		if outcome.FirstFailure.N != 1 || outcome.FirstFailure.Reason != RetryInvalidStructure {
			t.Fatalf("FirstFailure reason wrong: %+v", outcome.FirstFailure)
		}
		if !errors.Is(outcome.FirstFailure.Err, errInvalid) {
			t.Fatalf("FirstFailure.Err must keep raw error: %v", outcome.FirstFailure.Err)
		}
		if outcome.FirstFailure.Result != res1 || outcome.FirstFailure.Result.Usage == nil ||
			outcome.FirstFailure.Result.Usage.TotalTokens != 3 || outcome.FirstFailure.Result.FinishReason != "length" {
			t.Fatalf("Decode failure must preserve ChatResult: %+v", outcome.FirstFailure.Result)
		}
		if !reflect.DeepEqual(fake.calls[1], base) {
			t.Fatalf("nil Rewrite must resend base verbatim: %+v", fake.calls[1])
		}
	})

	t.Run("empty reason normalizes to parse_error", func(t *testing.T) {
		base := retryTestBaseRequest()
		errDecode := errors.New("cannot parse")
		fake := &retryTestChatCaller{fn: func(attempt int, _ ChatRequest) (*ChatResult, error) {
			return &ChatResult{Content: "x"}, nil
		}}
		outcome, err := DoChat(context.Background(), fake, base, RetryOptions[string]{
			MaxAttempts: 2,
			Decode: func(_ *ChatResult, attempt int) (string, string, error) {
				if attempt == 1 {
					return "", "", errDecode
				}
				return "ok", "", nil
			},
		})
		if err != nil {
			t.Fatalf("retry must recover: %v", err)
		}
		if outcome.FirstFailure == nil || outcome.FirstFailure.Reason != RetryParseError {
			t.Fatalf("empty reason must normalize to %q: %+v", RetryParseError, outcome.FirstFailure)
		}
		if !errors.Is(outcome.FirstFailure.Err, errDecode) {
			t.Fatalf("FirstFailure.Err must keep raw error: %v", outcome.FirstFailure.Err)
		}
	})
}

func TestDoChat_ExhaustsMaxAttempts(t *testing.T) {
	t.Run("chat errors", func(t *testing.T) {
		base := retryTestBaseRequest()
		err1 := errors.New("first boom")
		err2 := errors.New("second boom")
		fake := &retryTestChatCaller{fn: func(attempt int, _ ChatRequest) (*ChatResult, error) {
			if attempt == 1 {
				return nil, err1
			}
			return nil, err2
		}}
		decodeCalls := 0
		outcome, err := DoChat(context.Background(), fake, base, RetryOptions[string]{
			MaxAttempts: 2,
			Decode: func(_ *ChatResult, _ int) (string, string, error) {
				decodeCalls++
				return "unexpected", "", nil
			},
		})
		if len(fake.calls) != 2 {
			t.Fatalf("must call Chat exactly MaxAttempts (no third call), got %d", len(fake.calls))
		}
		if decodeCalls != 0 {
			t.Fatalf("chat failures must not call Decode, got %d decode calls", decodeCalls)
		}
		if err != err2 || !errors.Is(err, err2) || errors.Is(err, err1) {
			t.Fatalf("exhausted error must be the last raw error, got %v", err)
		}
		if outcome.Attempts != 2 || outcome.Value != "" || outcome.Chat != nil {
			t.Fatalf("exhausted outcome wrong: %+v", outcome)
		}
		if outcome.FirstFailure == nil || outcome.FirstFailure.N != 1 ||
			outcome.FirstFailure.Reason != RetryChatError || !errors.Is(outcome.FirstFailure.Err, err1) {
			t.Fatalf("FirstFailure wrong: %+v", outcome.FirstFailure)
		}
		if outcome.LastFailure == nil || outcome.LastFailure.N != 2 ||
			outcome.LastFailure.Reason != RetryChatError || !errors.Is(outcome.LastFailure.Err, err2) {
			t.Fatalf("LastFailure wrong: %+v", outcome.LastFailure)
		}
	})

	t.Run("decode failures keep last successful ChatResult", func(t *testing.T) {
		base := retryTestBaseRequest()
		res1 := &ChatResult{Content: "bad-1"}
		res2 := &ChatResult{Content: "bad-2"}
		errA := errors.New("decode A")
		errB := errors.New("decode B")
		fake := &retryTestChatCaller{fn: func(attempt int, _ ChatRequest) (*ChatResult, error) {
			if attempt == 1 {
				return res1, nil
			}
			return res2, nil
		}}
		outcome, err := DoChat(context.Background(), fake, base, RetryOptions[string]{
			MaxAttempts: 2,
			Decode: func(_ *ChatResult, attempt int) (string, string, error) {
				if attempt == 1 {
					return "", RetryInvalidStructure, errA
				}
				return "", RetryInvalidStructure, errB
			},
		})
		if len(fake.calls) != 2 {
			t.Fatalf("must stop at MaxAttempts, got %d calls", len(fake.calls))
		}
		if err != errB || !errors.Is(err, errB) {
			t.Fatalf("exhausted error must be the last raw decode error, got %v", err)
		}
		if outcome.Attempts != 2 || outcome.Value != "" || outcome.Chat != res2 {
			t.Fatalf("exhausted outcome wrong: %+v", outcome)
		}
		if outcome.FirstFailure == nil || outcome.FirstFailure.N != 1 || outcome.FirstFailure.Result != res1 {
			t.Fatalf("FirstFailure wrong: %+v", outcome.FirstFailure)
		}
		if outcome.LastFailure == nil || outcome.LastFailure.N != 2 || outcome.LastFailure.Result != res2 {
			t.Fatalf("LastFailure wrong: %+v", outcome.LastFailure)
		}
	})
}

func TestDoChat_AttemptBudget(t *testing.T) {
	t.Run("Rewrite nil resends base", func(t *testing.T) {
		base := retryTestBaseRequest()
		errBoom := errors.New("boom")
		fake := &retryTestChatCaller{fn: func(attempt int, _ ChatRequest) (*ChatResult, error) {
			if attempt == 1 {
				return nil, errBoom
			}
			return &ChatResult{Content: "ok"}, nil
		}}
		_, err := DoChat(context.Background(), fake, base, RetryOptions[string]{
			MaxAttempts: 2,
			Decode: func(_ *ChatResult, _ int) (string, string, error) {
				return "ok", "", nil
			},
		})
		if err != nil {
			t.Fatalf("retry must recover: %v", err)
		}
		if len(fake.calls) != 2 {
			t.Fatalf("want 2 calls, got %d", len(fake.calls))
		}
		if !reflect.DeepEqual(fake.calls[1], base) {
			t.Fatalf("Rewrite=nil must resend base: %+v", fake.calls[1])
		}
	})

	t.Run("MaxAttempts 1 does not retry", func(t *testing.T) {
		base := retryTestBaseRequest()
		errBoom := errors.New("boom")
		fake := &retryTestChatCaller{fn: func(_ int, _ ChatRequest) (*ChatResult, error) {
			return nil, errBoom
		}}
		outcome, err := DoChat(context.Background(), fake, base, RetryOptions[string]{
			MaxAttempts: 1,
			Decode: func(_ *ChatResult, _ int) (string, string, error) {
				return "ok", "", nil
			},
		})
		if len(fake.calls) != 1 {
			t.Fatalf("MaxAttempts=1 must call Chat once, got %d", len(fake.calls))
		}
		if !errors.Is(err, errBoom) || outcome.Attempts != 1 {
			t.Fatalf("unexpected exhausted outcome: %+v err=%v", outcome, err)
		}
	})

	t.Run("MaxAttempts <= 0 treated as 1", func(t *testing.T) {
		for _, maxAttempts := range []int{0, -3} {
			base := retryTestBaseRequest()
			errBoom := errors.New("boom")
			fake := &retryTestChatCaller{fn: func(_ int, _ ChatRequest) (*ChatResult, error) {
				return nil, errBoom
			}}
			outcome, err := DoChat(context.Background(), fake, base, RetryOptions[string]{
				MaxAttempts: maxAttempts,
				Decode: func(_ *ChatResult, _ int) (string, string, error) {
					return "ok", "", nil
				},
			})
			if len(fake.calls) != 1 {
				t.Fatalf("MaxAttempts=%d must call Chat once, got %d", maxAttempts, len(fake.calls))
			}
			if !errors.Is(err, errBoom) || outcome.Attempts != 1 {
				t.Fatalf("MaxAttempts=%d outcome wrong: %+v err=%v", maxAttempts, outcome, err)
			}
		}
	})

	t.Run("nil Decode returns error without calling Chat", func(t *testing.T) {
		base := retryTestBaseRequest()
		fake := &retryTestChatCaller{fn: func(_ int, _ ChatRequest) (*ChatResult, error) {
			t.Fatal("Chat must not be called when Decode is nil")
			return nil, nil
		}}
		outcome, err := DoChat(context.Background(), fake, base, RetryOptions[string]{MaxAttempts: 2})
		if err == nil {
			t.Fatal("nil Decode must return a configuration error")
		}
		if len(fake.calls) != 0 {
			t.Fatalf("Chat must not be called on configuration error, got %d calls", len(fake.calls))
		}
		if outcome.Attempts != 0 || outcome.FirstFailure != nil || outcome.LastFailure != nil {
			t.Fatalf("configuration error must return zero outcome: %+v", outcome)
		}
	})
}

func TestDoChat_IsolatesMetadataAndWrapsChatError(t *testing.T) {
	base := retryTestBaseRequest()
	errBoom := errors.New("transport boom")
	fake := &retryTestChatCaller{fn: func(attempt int, _ ChatRequest) (*ChatResult, error) {
		if attempt == 1 {
			return nil, errBoom
		}
		return &ChatResult{Content: "ok"}, nil
	}}

	var wrapInput error
	outcome, err := DoChat(context.Background(), fake, base, RetryOptions[string]{
		MaxAttempts: 2,
		WrapChatError: func(err error) error {
			wrapInput = err
			return errors.New("board x chat: " + err.Error())
		},
		Rewrite: func(req ChatRequest, _ RetryAttempt) ChatRequest {
			req.Metadata["mutated"] = "yes"
			req.Messages[0].Content = "changed"
			return req
		},
		Decode: func(_ *ChatResult, _ int) (string, string, error) {
			return "ok", "", nil
		},
	})
	if err != nil || outcome.Attempts != 2 {
		t.Fatalf("retry must recover: outcome=%+v err=%v", outcome, err)
	}
	if wrapInput != errBoom {
		t.Fatalf("WrapChatError must receive the raw transport error, got %v", wrapInput)
	}
	if outcome.FirstFailure == nil || outcome.FirstFailure.Err.Error() != "board x chat: transport boom" {
		t.Fatalf("recorded chat error must be wrapped, got %+v", outcome.FirstFailure)
	}
	if _, exists := base.Metadata["mutated"]; exists {
		t.Fatal("Rewrite must not mutate base.Metadata")
	}
	if base.Messages[0].Content != "sys" {
		t.Fatalf("Rewrite must not mutate base.Messages, got %+v", base.Messages)
	}
}
