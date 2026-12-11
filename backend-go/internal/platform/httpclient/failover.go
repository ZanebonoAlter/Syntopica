// Failover transport for the globally configured outbound proxy.
//
// A dead proxy (process down, port refusing) used to fail EVERY outbound
// request at the dial step — feed fetch, Firecrawl, LLM calls alike — even
// when the target is reachable directly. The failover transport adds two
// behaviours on top of the plain configured proxy:
//
//   - Circuit breaker: a dial to the proxy address itself failing marks the
//     proxy down for proxyFailoverWindow; the failing request is retried
//     once, directly (safe for every method: a dial failure means nothing
//     was sent). While the breaker is open, requests skip the proxy
//     entirely — no proxy dial latency.
//   - Lazy probe recovery: when the window expires, exactly one in-flight
//     request (single-flight under the breaker mutex) retries the proxy.
//     Any non-dial outcome (target 404/502/timeout through a reachable
//     proxy) proves the proxy path alive and closes the breaker; another
//     dial failure extends the window. Proxy reachability — not target
//     reachability — is the health signal.
//
// The proxy address is stored atomically (see SetProxy), so every runtime
// change is visible to all clients built via New immediately, without a
// restart; changing or clearing the address resets the breaker.

package httpclient

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// proxyFailoverWindow is how long the breaker stays open (all requests go
// direct) after a dial-to-proxy failure, before a single probe request is
// allowed to retry the proxy. Package var so tests can shorten it.
var proxyFailoverWindow = 60 * time.Second

// failoverTransport routes crawl-scoped clients (WithCrawlScope: feed
// fetching, article extraction, upstream image pulls) through the configured
// proxy while a breaker watches proxy health; it is the package-level
// transport those clients share.
type failoverTransport struct {
	proxy        *http.Transport
	boundedProxy *http.Transport // leaves time for validated direct fallback
	// direct dials without the configured proxy. It keeps the standard
	// ProxyFromEnvironment so the unconfigured behaviour (HTTP_PROXY /
	// HTTPS_PROXY env fallback, loopback never proxied) is preserved, both
	// for the no-proxy route and for breaker fallback retries.
	direct *http.Transport

	breaker proxyBreaker
}

// ProxyUnreachableError means proxy dialing failed (or the breaker skipped it)
// and the direct fallback also failed.
type ProxyUnreachableError struct{ Err error }

func (e *ProxyUnreachableError) Error() string {
	return "outbound proxy unreachable and direct fallback failed"
}
func (e *ProxyUnreachableError) Unwrap() error { return e.Err }

type directFallbackBody struct{ io.ReadCloser }

func (b directFallbackBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	if err != nil && err != io.EOF {
		err = &ProxyUnreachableError{Err: err}
	}
	return n, err
}

type proxySnapshotKey struct{}

// newFailoverTransport clones the default transport settings so both routes
// keep the stdlib TLS/idle defaults; the proxy route's dialer tags failures
// addressed to the proxy itself (see proxyDialContext).
func newFailoverTransport() *failoverTransport {
	base, ok := http.DefaultTransport.(*http.Transport)
	if !ok {
		// Unreachable with the stdlib DefaultTransport; defensive clone
		// target so the construction below cannot nil-panic.
		base = &http.Transport{}
	}
	return &failoverTransport{
		proxy:        newProxyTransport(base, 30*time.Second),
		boundedProxy: newProxyTransport(base, 2*time.Second),
		direct:       base.Clone(),
	}
}

var (
	transportOnce   sync.Once
	sharedTransport *failoverTransport
)

// packageTransport returns the process-wide failover transport. All clients
// built via New without an explicit transport share it, which is what makes
// SetProxy changes effective for already-built clients.
func packageTransport() *failoverTransport {
	transportOnce.Do(func() { sharedTransport = newFailoverTransport() })
	return sharedTransport
}

func newProxyTransport(base *http.Transport, timeout time.Duration) *http.Transport {
	t := base.Clone()
	t.Proxy = func(req *http.Request) (*url.URL, error) {
		proxy, _ := req.Context().Value(proxySnapshotKey{}).(*url.URL)
		if proxy == nil {
			return nil, errors.New("missing outbound proxy snapshot")
		}
		return proxy, nil
	}
	dialer := &net.Dialer{Timeout: timeout, KeepAlive: 30 * time.Second}
	t.DialContext = func(ctx context.Context, network, addr string) (net.Conn, error) {
		conn, err := dialer.DialContext(ctx, network, addr)
		if err != nil {
			if proxy, ok := ctx.Value(proxySnapshotKey{}).(*url.URL); ok && dialAddrMatchesProxy(addr, proxy) {
				return conn, &proxyDialError{addr: addr, err: err}
			}
		}
		return conn, err
	}
	return t
}

// RoundTrip implements http.RoundTripper with the breaker state machine:
//
//	healthy ──dial-to-proxy failure──► open (downUntil=now+window)
//	    ▲                                  │
//	    │ probe result: proxy path alive   │ window expired: single-flight
//	    └──────────────────────────────────┘ probe (others go direct)
//
// Target-side failures through a reachable proxy (502, CONNECT refused,
// target timeout) never open the breaker: such targets may need the proxy,
// and a direct retry would not do better.
func (f *failoverTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	return f.roundTrip(req, f.proxy, f.direct, false)
}

func (f *failoverTransport) roundTrip(req *http.Request, proxy, direct http.RoundTripper, reportFallback bool) (*http.Response, error) {
	if req.URL == nil || isLoopbackHost(req.URL.Hostname()) {
		return direct.RoundTrip(req)
	}
	proxyURL, acquired := f.breaker.tryAcquireProxy()
	if proxyURL == nil {
		return direct.RoundTrip(req)
	}
	if acquired {
		proxyReq := req.WithContext(context.WithValue(req.Context(), proxySnapshotKey{}, proxyURL))
		resp, err := proxy.RoundTrip(proxyReq)
		dialFailed := isProxyDialFailure(err)
		f.breaker.finish(proxyURL, dialFailed)
		if !dialFailed {
			return resp, err
		}
	}
	// The proxy wasn't dialed, or dialing it failed before a request was sent.
	resp, err := direct.RoundTrip(req)
	if reportFallback {
		if err != nil {
			return nil, &ProxyUnreachableError{Err: err}
		}
		if resp != nil && resp.Body != nil {
			// The direct fallback can still fail after receiving headers.
			resp.Body = directFallbackBody{resp.Body}
		}
	}
	return resp, err
}

// proxyBreaker is the three-state breaker (healthy / open / probing). All
// transitions happen under one mutex; the cost is one lock per request.
type proxyBreaker struct {
	mu        sync.Mutex
	downUntil time.Time // zero = healthy
	probing   bool      // a window-expiry probe is in flight
}

// tryAcquireProxy reports whether this attempt may use the proxy. In the
// healthy state every attempt may. In the open state none may. In the
// expired state exactly one attempt becomes the prober (single-flight):
// concurrent requests go direct instead of stampeding the dead proxy.
func (b *proxyBreaker) tryAcquireProxy() (*url.URL, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	proxy := currentProxyURL()
	if proxy == nil {
		return nil, false
	}
	if b.downUntil.IsZero() {
		return proxy, true
	}
	if time.Now().Before(b.downUntil) || b.probing {
		return proxy, false
	}
	b.probing = true
	return proxy, true
}

func (b *proxyBreaker) finish(proxy *url.URL, dialFailed bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if currentProxyURL() != proxy {
		return // An in-flight result must not change the new proxy's health.
	}
	b.downUntil = time.Time{}
	if dialFailed {
		b.downUntil = time.Now().Add(proxyFailoverWindow)
	}
	b.probing = false
}

func (b *proxyBreaker) setProxy(proxy *url.URL) {
	b.mu.Lock()
	defer b.mu.Unlock()
	proxyURLValue.Store(proxy)
	b.downUntil = time.Time{}
	b.probing = false
}

// proxyDialError marks a failed dial whose target address was the proxy
// address. Tagging at the dial layer — instead of inspecting error chains —
// is scheme-independent and immune to how net/http nests proxy dial errors
// (all proxy dials surface as `proxyconnect tcp: ...`, hiding the inner
// dial OpError from a first-match errors.As).
type proxyDialError struct {
	addr string
	err  error
}

func (e *proxyDialError) Error() string { return "proxy dial " + e.addr + ": " + e.err.Error() }
func (e *proxyDialError) Unwrap() error { return e.err }

// isProxyDialFailure reports whether err is a network-layer dial failure
// whose target was the proxy address itself (connection refused, dial
// timeout). Failures past the dial — CONNECT refusals, target errors, TLS
// alerts from a listening proxy — are proxy-alive signals, not proxy-down
// signals.
func isProxyDialFailure(err error) bool {
	var pde *proxyDialError
	return errors.As(err, &pde)
}

func dialAddrMatchesProxy(addr string, proxy *url.URL) bool {
	host, port, err := net.SplitHostPort(addr)
	return err == nil && strings.EqualFold(host, proxy.Hostname()) && port == defaultProxyPort(proxy)
}

func defaultProxyPort(proxy *url.URL) string {
	if p := proxy.Port(); p != "" {
		return p
	}
	switch proxy.Scheme {
	case "https":
		return "443"
	case "socks5":
		return "1080"
	default:
		return "80"
	}
}
