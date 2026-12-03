package service

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"syscall"
	"testing"

	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/platform/httpclient"
	"syntopica-backend/internal/platform/safefetch"
)

func TestSubscriptionFetchClassifiesAndRedactsFailures(t *testing.T) {
	const sensitiveURL = "http://secret-user:secret-pass@10.0.0.7/intranet?token=secret-token"
	directErr := fmt.Errorf("dial failed at %s: %w", sensitiveURL, syscall.ENETUNREACH)
	table := []struct {
		name, code, message string
		proxy               bool
		body                string
		err                 error
	}{
		{name: "DNS failure", code: "target_unreachable", message: "无法访问订阅站点", err: &net.DNSError{Name: sensitiveURL, IsNotFound: true}},
		{name: "no route without proxy", code: "proxy_required", message: "配置出站代理", err: directErr},
		{name: "proxy and direct both failed", code: "proxy_unreachable", message: "回退直连也失败", proxy: true, err: &httpclient.ProxyUnreachableError{Err: directErr}},
		{name: "configured proxy is not evidence of proxy failure", code: "target_unreachable", message: "无法访问订阅站点", proxy: true, err: directErr},
		{name: "HTML instead of feed", code: "not_a_feed", message: "不是 RSS 或 Atom 订阅源", body: "<html>" + sensitiveURL + "</html>"},
		{name: "blocked IP", code: "internal_address_forbidden", message: "未经授权不允许访问", err: fmt.Errorf("redirect to %s: %w", sensitiveURL, &safefetch.PrivateAddressError{IP: net.ParseIP("10.0.0.7")})},
	}
	for _, tc := range table {
		t.Run(tc.name, func(t *testing.T) {
			if tc.proxy {
				require.NoError(t, httpclient.SetProxy("http://127.0.0.1:1"))
			}
			t.Cleanup(func() { require.NoError(t, httpclient.SetProxy("")) })
			t.Cleanup(SetSubscriptionFetcher(func(_ context.Context, _ string, opts safefetch.Options) (*safefetch.Result, error) {
				require.NotNil(t, opts.Channel)
				return &safefetch.Result{StatusCode: http.StatusOK, Body: []byte(tc.body)}, tc.err
			}))
			_, err := NewFeedCreateService(nil).VerifySubscriptionURL(context.Background(), "https://example.com/feed")
			var failure *FeedFetchError
			require.ErrorAs(t, err, &failure)
			require.Equal(t, tc.code, failure.Code)
			require.ErrorContains(t, err, tc.message)
			for _, secret := range []string{sensitiveURL, "10.0.0.7", "intranet", "secret-user", "secret-pass", "secret-token"} {
				require.NotContains(t, err.Error(), secret)
			}
		})
	}
}
