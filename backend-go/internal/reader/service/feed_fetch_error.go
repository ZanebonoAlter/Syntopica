package service

import (
	"errors"
	"syscall"

	"syntopica-backend/internal/platform/httpclient"
	"syntopica-backend/internal/platform/safefetch"
)

const (
	feedTargetUnreachable = "target_unreachable"
	feedProxyRequired     = "proxy_required"
	feedProxyUnreachable  = "proxy_unreachable"
	feedNotAFeed          = "not_a_feed"
	feedInternalForbidden = "internal_address_forbidden"
)

// FeedFetchError is safe to return to the client. It keeps the validation
// sentinel but never includes the raw URL, addresses, or transport error.
type FeedFetchError struct {
	Code    string
	message string
	kind    error
}

func (e *FeedFetchError) Error() string { return e.message }
func (e *FeedFetchError) Unwrap() error { return e.kind }

func targetUnreachableError() *FeedFetchError {
	return &FeedFetchError{feedTargetUnreachable, "无法访问订阅站点，请检查地址是否有效、站点是否可从本机访问。", ErrFeedVerification}
}

func classifySubscriptionFetchError(err error, proxyConfigured bool) *FeedFetchError {
	var failedProxy *httpclient.ProxyUnreachableError
	switch {
	case errors.Is(err, safefetch.ErrPrivateAddress):
		return &FeedFetchError{feedInternalForbidden, "订阅地址指向内网，未经授权不允许访问。", errors.Join(ErrFeedVerification, safefetch.ErrPrivateAddress)}
	case errors.As(err, &failedProxy):
		return &FeedFetchError{feedProxyUnreachable, "无法连接出站代理，回退直连也失败。请检查设置 → 代理中的地址和代理服务状态。", ErrFeedVerification}
	case !proxyConfigured && (errors.Is(err, syscall.ENETUNREACH) || errors.Is(err, syscall.EHOSTUNREACH) || errors.Is(err, safefetch.ErrTimeout)):
		// 境外站点被丢包通常表现为超时而不是 ENETUNREACH：只认 errno 会让这一类
		// 实际不可达（review R-1）。未配代理时超时也一并归类为「可能需要代理」。
		// 保留 ErrTimeout 哨兵：accept 等调用方靠 errors.Is 判「验证失败可重试」，
		// 归类只换 code/文案，不得截断错误链。
		return &FeedFetchError{feedProxyRequired, "本机无法直连该站点，可能需要在设置 → 代理中配置出站代理。", errors.Join(ErrFeedVerification, safefetch.ErrTimeout)}
	case errors.Is(err, safefetch.ErrTimeout):
		classified := targetUnreachableError()
		classified.kind = errors.Join(ErrFeedVerification, safefetch.ErrTimeout)
		return classified
	default:
		return targetUnreachableError()
	}
}
