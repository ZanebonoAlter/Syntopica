// Package safefetch provides an SSRF-hardened HTTP fetcher for untrusted URLs
// (RSS feed availability checks, catalog probes). It is deliberately separate
// from internal/platform/httpclient: that factory serves trusted first-party
// outbound calls (proxies, tracing), while this package enforces the
// private-source safety contract of openspec change improve-discovery-
// recommendations (design.md D7):
//
//   - only http/https schemes;
//   - every hop (initial URL and each redirect target) re-resolves DNS and ALL
//     resolved IPs must pass IsAllowed — loopback/RFC1918/link-local (incl.
//     cloud metadata 169.254.169.254)/multicast/unspecified and their IPv6
//     counterparts are rejected unless explicitly whitelisted via AllowedIPs;
//   - strict preflight plus net.Dialer.Control validation on every actual
//     connect; hostname dialing retains standard-library Happy Eyeballs racing;
//   - direct transport disables environment proxies; an injected channel owns
//     proxy routing and failover without weakening the policy above;
//   - redirects are validated and counted per hop, exceeding MaxRedirects
//     fails with ErrTooManyRedirects;
//   - response bodies are capped at MaxBytes (ErrBodyTooLarge beyond);
//   - timeouts surface as ErrTimeout (errors.Is-identifiable).
package safefetch

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// 默认限制（design.md D7：单次超时 10 秒、响应上限 2MiB、重定向最多 3 次）。
const (
	DefaultTimeout      = 10 * time.Second
	DefaultMaxBytes     = int64(2 << 20) // 2 MiB
	DefaultMaxRedirects = 3
)

// Channel decides how a policy-validated request leaves the process. A nil
// Channel always means direct; safefetch never reads proxy configuration or
// environment variables.
// A channel that falls back to direct must use the supplied validated transport.
type Channel func(req *http.Request, direct http.RoundTripper) (*http.Response, error)

const maxDialTimeout = 5 * time.Second

func newPolicyDialer(cfg Options) *net.Dialer {
	return &net.Dialer{
		Timeout:       min(maxDialTimeout, cfg.Timeout/2),
		FallbackDelay: max(time.Nanosecond, min(300*time.Millisecond, cfg.Timeout/4)),
		KeepAlive:     30 * time.Second,
		ControlContext: func(_ context.Context, _, address string, _ syscall.RawConn) error {
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return err
			}
			host, _, _ = strings.Cut(host, "%") // Strip the zone on scoped IPv6 addresses.
			ip := net.ParseIP(host)
			if !IsAllowed(ip, cfg.AllowedIPs) {
				return &PrivateAddressError{IP: ip}
			}
			return nil
		},
	}
}

// Options configures a single Fetch call. Zero values select the defaults
// above; AllowedIPs is the explicit opt-in for otherwise-blocked ranges
// (e.g. a user-authorized self-hosted intranet endpoint). Authorization is
// per-request, never global — private/loopback addresses stay rejected by
// default.
type Options struct {
	// Timeout bounds the whole exchange (connect + response + body read).
	Timeout time.Duration
	// MaxBytes caps the response body; bodies larger than this fail with
	// ErrBodyTooLarge.
	MaxBytes int64
	// MaxRedirects is the maximum number of redirects followed.
	MaxRedirects int
	// AllowedIPs explicitly whitelists network ranges that the default policy
	// would reject (loopback, RFC1918, link-local, ...).
	AllowedIPs []*net.IPNet
	// Channel is injected by the caller according to its egress scope. Nil
	// preserves the historical direct-only behaviour.
	Channel Channel
	// TLSClientConfig overrides TLS for the direct route, including fallback.
	TLSClientConfig *tls.Config

	lookupIPAddr func(context.Context, string) ([]net.IPAddr, error)
	dialHostname func(context.Context, string, string, *net.Dialer) (net.Conn, error)
}

// Result is the bounded response of a successful fetch. Any HTTP status —
// including 4xx/5xx — is returned as a Result with nil error: transport-level
// safety violations and size/timeout violations are errors, HTTP semantics
// are the caller's business.
type Result struct {
	StatusCode  int
	Body        []byte
	FinalURL    string
	ContentType string
	Redirects   int
	// RetryAfterSeconds is the Retry-After header parsed as delta-seconds
	// (0 when the header is absent, not an integer, or negative). §429 handling
	// of the discovery availability state machine consumes it to bound the
	// next-check delay (design.md D7: 429 按 Retry-After 有界推迟).
	RetryAfterSeconds int
}

// parseRetryAfter parses the delta-seconds form of Retry-After. The HTTP-date
// form is intentionally not parsed — callers fall back to their default
// delay when the value is not a positive integer.
func parseRetryAfter(value string) int {
	v := strings.TrimSpace(value)
	if v == "" {
		return 0
	}
	seconds, err := strconv.Atoi(v)
	if err != nil || seconds <= 0 {
		return 0
	}
	return seconds
}

func (o Options) withDefaults() Options {
	if o.Timeout <= 0 {
		o.Timeout = DefaultTimeout
	}
	if o.MaxBytes <= 0 {
		o.MaxBytes = DefaultMaxBytes
	}
	if o.MaxRedirects <= 0 {
		o.MaxRedirects = DefaultMaxRedirects
	}
	if o.lookupIPAddr == nil {
		o.lookupIPAddr = net.DefaultResolver.LookupIPAddr
	}
	if o.dialHostname == nil {
		o.dialHostname = func(ctx context.Context, network, address string, dialer *net.Dialer) (net.Conn, error) {
			return dialer.DialContext(ctx, network, address)
		}
	}
	return o
}

// IsAllowed reports whether ip may be fetched. It returns true only when ip
// falls into one of the explicitly allowed ranges, or when ip is a public
// unicast address. Everything else is rejected: loopback, RFC1918 private,
// ULA (fc00::/7), link-local unicast/multicast (169.254.0.0/16 covers the
// cloud metadata address 169.254.169.254, fe80::/10), multicast, unspecified,
// 0.0.0.0/8, 100.64.0.0/10 (CGNAT), broadcast and other reserved ranges.
// IPv4-mapped IPv6 addresses are unwrapped and judged as IPv4.
func IsAllowed(ip net.IP, allowed []*net.IPNet) bool {
	if ip == nil {
		return false
	}
	for _, n := range allowed {
		if n != nil && n.Contains(ip) {
			return true
		}
	}
	if v4 := ip.To4(); v4 != nil {
		switch {
		case v4[0] == 0: // 0.0.0.0/8 "this network"
			return false
		case v4[0] == 100 && v4[1]&0xc0 == 0x40: // 100.64.0.0/10 CGNAT shared range
			return false
		case v4[0]&0xf0 == 0xf0: // 240.0.0.0/4 class E reserved (incl. 255.255.255.255)
			return false
		}
	}
	switch {
	case ip.IsLoopback():
		return false
	case ip.IsPrivate():
		return false
	case ip.IsLinkLocalUnicast():
		return false
	case ip.IsLinkLocalMulticast():
		return false
	case ip.IsInterfaceLocalMulticast():
		return false
	case ip.IsMulticast():
		return false
	case ip.IsUnspecified():
		return false
	}
	return true
}

// Fetch performs a GET against rawURL under the Options safety policy.
// See the package comment for the enforced guarantees.
func Fetch(ctx context.Context, rawURL string, opts Options) (*Result, error) {
	cfg := opts.withDefaults()
	ctx, cancel := context.WithTimeout(ctx, cfg.Timeout)
	defer cancel()

	u, err := url.Parse(rawURL)
	if err != nil {
		return nil, fmt.Errorf("safefetch: invalid URL: %w", err)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return nil, ErrUnsupportedScheme
	}

	redirects := 0
	finalURL := u.String()
	transport := directTransport(cfg)
	defer transport.CloseIdleConnections()

	policy := policyTransport{cfg: cfg, direct: transport}
	if len(cfg.AllowedIPs) != 0 {
		// An authorized endpoint cannot grant its IP exceptions to another origin.
		policy.origin = originOf(u)
		publicCfg := cfg
		publicCfg.AllowedIPs = nil
		public := directTransport(publicCfg)
		defer public.CloseIdleConnections()
		policy.public = public
	}

	client := &http.Client{
		Transport: policy,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if req.URL.Scheme != "http" && req.URL.Scheme != "https" {
				return ErrUnsupportedScheme
			}
			if len(via) > cfg.MaxRedirects {
				return ErrTooManyRedirects
			}
			redirects = len(via)
			finalURL = req.URL.String()
			return nil
		},
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, fmt.Errorf("safefetch: build request: %w", err)
	}
	req.Header.Set("User-Agent", "Syntopica-SafeFetch/1.0")

	resp, err := client.Do(req)
	if err != nil {
		return nil, normalizeError(err, cfg.Timeout)
	}
	defer func() { _ = resp.Body.Close() }()

	body, err := io.ReadAll(io.LimitReader(resp.Body, cfg.MaxBytes+1))
	if err != nil {
		return nil, normalizeError(err, cfg.Timeout)
	}
	if int64(len(body)) > cfg.MaxBytes {
		return nil, ErrBodyTooLarge
	}

	return &Result{
		StatusCode:  resp.StatusCode,
		Body:        body,
		FinalURL:    finalURL,
		ContentType: resp.Header.Get("Content-Type"),
		Redirects:   redirects,

		RetryAfterSeconds: parseRetryAfter(resp.Header.Get("Retry-After")),
	}, nil
}

func directTransport(cfg Options) *http.Transport {
	return &http.Transport{
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			return dialValidated(ctx, network, addr, cfg)
		},
		TLSClientConfig: cfg.TLSClientConfig,
	}
}

type policyTransport struct {
	cfg    Options
	direct http.RoundTripper
	origin string
	public http.RoundTripper
}

func originOf(u *url.URL) string {
	port := u.Port()
	if port == "" {
		port = "80"
		if u.Scheme == "https" {
			port = "443"
		}
	}
	return u.Scheme + "://" + net.JoinHostPort(strings.ToLower(u.Hostname()), port)
}

func (p policyTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	cfg, direct := p.cfg, p.direct
	if p.public != nil && originOf(req.URL) != p.origin {
		cfg.AllowedIPs = nil
		direct = p.public
	}
	private, err := validateTarget(req.Context(), req.URL, cfg)
	if err != nil {
		return nil, err
	}
	if private || cfg.Channel == nil {
		return direct.RoundTrip(req)
	}
	return cfg.Channel(req, direct)
}

// validateTarget performs the strict preflight: one blocked address rejects the
// whole request. Its bool result is true only when every address is blocked
// (and therefore explicitly allowed); such intranet targets bypass the proxy.
func validateTarget(ctx context.Context, u *url.URL, cfg Options) (bool, error) {
	ips, err := cfg.lookupIPAddr(ctx, u.Hostname())
	if err != nil {
		return false, fmt.Errorf("safefetch: DNS lookup %q: %w", u.Hostname(), err)
	}
	if len(ips) == 0 {
		return false, fmt.Errorf("safefetch: no addresses resolved for %q", u.Hostname())
	}
	allPrivate := true
	for _, ia := range ips {
		if !IsAllowed(ia.IP, cfg.AllowedIPs) {
			return false, &PrivateAddressError{IP: ia.IP}
		}
		if IsAllowed(ia.IP, nil) {
			allPrivate = false
		}
	}
	return allPrivate, nil
}

// dialValidated dials the hostname so net.Dialer provides parallel IPv4/IPv6
// racing and a per-address timeout independent of the whole-request budget.
// Control validates every actual connect, closing the DNS-rebinding window.
func dialValidated(ctx context.Context, network, addr string, cfg Options) (net.Conn, error) {
	if _, _, err := net.SplitHostPort(addr); err != nil {
		return nil, fmt.Errorf("safefetch: invalid dial address: %w", err)
	}
	return cfg.dialHostname(ctx, network, addr, newPolicyDialer(cfg))
}

// normalizeError unwraps *url.Error (and friends) into the typed sentinel
// errors. PrivateAddressError is returned bare on purpose: url.Error's message
// embeds the full request URL, which for a blocked private target is exactly
// what must not leak.
func normalizeError(err error, timeout time.Duration) error {
	if err == nil {
		return nil
	}
	var pae *PrivateAddressError
	if errors.As(err, &pae) {
		return pae
	}
	if errors.Is(err, ErrTooManyRedirects) {
		return ErrTooManyRedirects
	}
	if errors.Is(err, ErrUnsupportedScheme) {
		return ErrUnsupportedScheme
	}
	var netErr net.Error
	if errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout()) {
		return &timeoutError{cause: err, budget: timeout}
	}
	return err
}
