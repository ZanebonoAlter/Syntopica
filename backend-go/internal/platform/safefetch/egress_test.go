package safefetch

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"golang.org/x/net/dns/dnsmessage"

	"syntopica-backend/internal/platform/httpclient"
)

func addresses(values ...string) func(context.Context, string) ([]net.IPAddr, error) {
	return func(context.Context, string) ([]net.IPAddr, error) {
		out := make([]net.IPAddr, 0, len(values))
		for _, value := range values {
			out = append(out, net.IPAddr{IP: net.ParseIP(value)})
		}
		return out, nil
	}
}

func feedServer(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "<rss/>") }

func TestFetchNilChannelIgnoresHTTPSProxy(t *testing.T) {
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer proxy.Close()
	t.Setenv("HTTPS_PROXY", proxy.URL)
	t.Setenv("NO_PROXY", "")

	server := httptest.NewTLSServer(http.HandlerFunc(feedServer))
	defer server.Close()
	roots := x509.NewCertPool()
	roots.AddCert(server.Certificate())
	opts := loopbackAllowed(t)
	opts.TLSClientConfig = &tls.Config{RootCAs: roots, ServerName: "127.0.0.1"}
	opts.lookupIPAddr = addresses("192.0.2.1")
	opts.dialHostname = func(ctx context.Context, network, _ string, d *net.Dialer) (net.Conn, error) {
		return d.DialContext(ctx, network, server.Listener.Addr().String())
	}
	res, err := Fetch(context.Background(), "https://example.com/feed", opts)
	require.NoError(t, err)
	require.Equal(t, "<rss/>", string(res.Body))
}

func TestFetchCrawlChannelObservesRuntimeProxyUpdates(t *testing.T) {
	opts := Options{Channel: httpclient.CrawlRoundTrip, lookupIPAddr: addresses("192.0.2.1")}
	defer func() { require.NoError(t, httpclient.SetProxy("")) }()
	for _, tag := range []string{"first proxy", "second proxy"} {
		proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.String() != "http://feed.example/item" {
				t.Errorf("proxy received unexpected request: %s", r.URL)
			}
			_, _ = io.WriteString(w, tag)
		}))
		t.Cleanup(proxy.Close)
		require.NoError(t, httpclient.SetProxy(proxy.URL))
		res, err := Fetch(context.Background(), "http://feed.example/item", opts)
		require.NoError(t, err)
		require.Equal(t, tag, string(res.Body))
	}
}

func TestFetchAuthorizedPrivateTargetBypassesInjectedChannel(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(feedServer))
	defer server.Close()
	opts := loopbackAllowed(t)
	opts.Channel = func(*http.Request, http.RoundTripper) (*http.Response, error) {
		t.Fatal("intranet target reached the injected channel")
		return nil, nil
	}
	res, err := Fetch(context.Background(), server.URL, opts)
	require.NoError(t, err)
	require.Equal(t, "<rss/>", string(res.Body))
}

func TestFetchProxyDialFailureFallsBackToValidatedDirectAndOpensBreaker(t *testing.T) {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	require.NoError(t, err)
	proxyAddr := listener.Addr().String()
	require.NoError(t, listener.Close())
	require.NoError(t, httpclient.SetProxy("http://"+proxyAddr))
	defer func() { require.NoError(t, httpclient.SetProxy("")) }()

	server := httptest.NewServer(http.HandlerFunc(feedServer))
	defer server.Close()
	opts := loopbackAllowed(t)
	opts.lookupIPAddr = addresses("192.0.2.1")
	opts.Channel = httpclient.CrawlRoundTrip
	opts.dialHostname = func(ctx context.Context, network, _ string, d *net.Dialer) (net.Conn, error) {
		return d.DialContext(ctx, network, server.Listener.Addr().String())
	}
	fetch := func() {
		res, err := Fetch(context.Background(), "http://feed.example/feed", opts)
		require.NoError(t, err)
		require.Equal(t, "<rss/>", string(res.Body))
	}
	fetch()

	listener, err = net.Listen("tcp4", proxyAddr)
	require.NoError(t, err)
	proxy := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	}))
	require.NoError(t, proxy.Listener.Close())
	proxy.Listener = listener
	proxy.Start()
	defer proxy.Close()
	fetch() // The proxy now listens, but must not be dialed during the open window.

	blocked := opts
	blocked.AllowedIPs = nil
	_, err = Fetch(context.Background(), "http://feed.example/feed", blocked)
	require.ErrorIs(t, err, ErrPrivateAddress)

	opts.dialHostname = func(context.Context, string, string, *net.Dialer) (net.Conn, error) {
		return nil, context.DeadlineExceeded
	}
	_, err = Fetch(context.Background(), "http://feed.example/feed", opts)
	var failedProxy *httpclient.ProxyUnreachableError
	require.ErrorAs(t, err, &failedProxy, "a direct failure while the breaker is open must retain the proxy failure category")
	require.ErrorIs(t, err, ErrTimeout)

	incomplete := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Length", "20")
		_, _ = io.WriteString(w, "<rss/>")
	}))
	defer incomplete.Close()
	opts.dialHostname = func(ctx context.Context, network, _ string, d *net.Dialer) (net.Conn, error) {
		return d.DialContext(ctx, network, incomplete.Listener.Addr().String())
	}
	_, err = Fetch(context.Background(), "http://feed.example/feed", opts)
	require.ErrorAs(t, err, &failedProxy, "the fallback can fail after the response headers")
	require.ErrorIs(t, err, io.ErrUnexpectedEOF)
}

func TestFetchRejectsMixedAddressesBeforeChannel(t *testing.T) {
	opts := Options{
		lookupIPAddr: addresses("192.0.2.1", "10.0.0.7"),
		Channel: func(*http.Request, http.RoundTripper) (*http.Response, error) {
			t.Fatal("mixed DNS answers reached the injected channel")
			return nil, nil
		},
	}
	_, err := Fetch(context.Background(), "http://mixed.example/feed", opts)
	require.ErrorIs(t, err, ErrPrivateAddress)
	require.NotContains(t, err.Error(), "10.0.0.7")
}

func TestFetchProxiedRedirectToPrivateTargetStopsBeforeChannel(t *testing.T) {
	calls := 0
	opts := Options{lookupIPAddr: func(ctx context.Context, host string) ([]net.IPAddr, error) {
		if host == "feed.example" {
			return addresses("192.0.2.1")(ctx, host)
		}
		return addresses("10.0.0.7")(ctx, host)
	}}
	opts.Channel = func(req *http.Request, _ http.RoundTripper) (*http.Response, error) {
		calls++
		return &http.Response{Request: req, StatusCode: http.StatusFound, Body: io.NopCloser(strings.NewReader("")),
			Header: http.Header{"Location": {"http://private.example/private"}}}, nil
	}
	_, err := Fetch(context.Background(), "http://feed.example/feed", opts)
	require.ErrorIs(t, err, ErrPrivateAddress)
	require.Equal(t, 1, calls)
}

func TestFetchRedirectCannotReuseAuthorizationOnAnotherPort(t *testing.T) {
	target := httptest.NewServer(http.HandlerFunc(feedServer))
	defer target.Close()
	initial := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL, http.StatusFound)
	}))
	defer initial.Close()
	_, err := Fetch(context.Background(), initial.URL, loopbackAllowed(t))
	require.ErrorIs(t, err, ErrPrivateAddress)
}

func TestFetchDeadlineIncludesDNSPreflight(t *testing.T) {
	opts := Options{
		Timeout: 20 * time.Millisecond,
		lookupIPAddr: func(ctx context.Context, _ string) ([]net.IPAddr, error) {
			if _, ok := ctx.Deadline(); !ok {
				t.Fatal("DNS preflight must share the fetch deadline")
			}
			<-ctx.Done()
			return nil, ctx.Err()
		},
	}
	_, err := Fetch(context.Background(), "http://feed.example/feed", opts)
	require.ErrorIs(t, err, ErrTimeout)
}

func TestFetchConnectRejectsPrivateAddressAfterPublicPreflight(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(feedServer))
	defer server.Close()
	_, err := Fetch(context.Background(), server.URL, Options{lookupIPAddr: addresses("192.0.2.1")})
	var privateErr *PrivateAddressError
	require.ErrorAs(t, err, &privateErr)
	require.Equal(t, "127.0.0.1", privateErr.IP.String())
}

func TestFetchHappyEyeballsRacesStalledIPv6Connection(t *testing.T) {
	listener, err := net.Listen("tcp6", "[::1]:0")
	if err != nil {
		t.Skipf("IPv6 unavailable: %v", err)
	}
	require.NoError(t, listener.Close())
	server := httptest.NewServer(http.HandlerFunc(feedServer))
	defer server.Close()
	resolver := loopbackDualStackResolver(t)
	_, port, err := net.SplitHostPort(server.Listener.Addr().String())
	require.NoError(t, err)

	var v6Pending, v4Raced atomic.Bool
	opts := loopbackAllowed(t)
	_, v6, err := net.ParseCIDR("::1/128")
	require.NoError(t, err)
	opts.AllowedIPs = append(opts.AllowedIPs, v6)
	opts.Timeout = 4 * time.Second
	opts.lookupIPAddr = resolver.LookupIPAddr
	opts.dialHostname = func(ctx context.Context, network, addr string, d *net.Dialer) (net.Conn, error) {
		if addr != "dualstack.example.:"+port || d.Timeout >= opts.Timeout {
			t.Errorf("want a hostname dial with a separate dial budget, got %s / %s", addr, d.Timeout)
		}
		d.Resolver = resolver
		validate := d.ControlContext
		d.ControlContext = func(ctx context.Context, network, address string, socket syscall.RawConn) error {
			if err := validate(ctx, network, address, socket); err != nil {
				return err
			}
			if network == "tcp6" {
				v6Pending.Store(true)
				defer v6Pending.Store(false)
				<-ctx.Done() // Simulate a SYN that stays pending until the dial is cancelled.
				return ctx.Err()
			}
			v4Raced.Store(v6Pending.Load())
			return nil
		}
		return d.DialContext(ctx, network, addr)
	}
	res, err := Fetch(context.Background(), "http://dualstack.example.:"+port, opts)
	require.NoError(t, err)
	require.True(t, v4Raced.Load(), "the IPv4 attempt must start while IPv6 is still pending")
	require.Equal(t, "<rss/>", string(res.Body))
}

func loopbackDualStackResolver(t *testing.T) *net.Resolver {
	t.Helper()
	dns, err := net.ListenPacket("udp4", "127.0.0.1:0")
	require.NoError(t, err)
	addr := dns.LocalAddr().String()
	done := make(chan struct{})
	t.Cleanup(func() { _ = dns.Close(); <-done })
	go func() {
		defer close(done)
		var packet [2048]byte
		for {
			n, from, err := dns.ReadFrom(packet[:])
			if err != nil {
				return
			}
			var query dnsmessage.Message
			if err := query.Unpack(packet[:n]); err != nil || len(query.Questions) != 1 {
				continue
			}
			question := query.Questions[0]
			answer := dnsmessage.Resource{Header: dnsmessage.ResourceHeader{Name: question.Name, Class: dnsmessage.ClassINET}}
			switch question.Type {
			case dnsmessage.TypeA:
				answer.Body = &dnsmessage.AResource{A: [4]byte{127, 0, 0, 1}}
			case dnsmessage.TypeAAAA:
				answer.Body = &dnsmessage.AAAAResource{AAAA: [16]byte{15: 1}}
			default:
				continue
			}
			response := dnsmessage.Message{Header: dnsmessage.Header{ID: query.ID, Response: true, RecursionAvailable: true},
				Questions: query.Questions, Answers: []dnsmessage.Resource{answer}}
			if bytes, err := response.Pack(); err == nil {
				_, _ = dns.WriteTo(bytes, from)
			}
		}
	}()
	return &net.Resolver{PreferGo: true, Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, addr)
	}}
}
