package service

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/platform/httpclient"
	"syntopica-backend/internal/platform/safefetch"
)

func TestCheckCandidateCrawlScopeKeepsAuthorizedPrivateDirect(t *testing.T) {
	db := setupCandidateCheckTestDB(t)
	svc := newCandidateCheckTestService(t, db)
	t.Cleanup(SetCandidateCheckFetcher(nil))

	var directCalls, proxyCalls atomic.Int32
	direct := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		directCalls.Add(1)
		_, _ = io.WriteString(w, validRSSBody)
	}))
	defer direct.Close()
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		proxyCalls.Add(1)
		_, _ = io.WriteString(w, validRSSBody)
	}))
	defer proxy.Close()
	require.NoError(t, httpclient.SetProxy(proxy.URL))
	t.Cleanup(func() { require.NoError(t, httpclient.SetProxy("")) })

	private := seedRSSCandidate(t, db, direct.URL, "private_allowed", true)
	res, err := svc.CheckCandidate(context.Background(), private.ID, safefetch.Options{})
	require.NoError(t, err)
	require.Equal(t, AvailabilityStatusOK, res.Availability)
	require.EqualValues(t, 1, directCalls.Load())
	require.Zero(t, proxyCalls.Load())

	public := seedRSSCandidate(t, db, "http://192.0.2.91/feed", "public", true)
	res, err = svc.CheckCandidate(context.Background(), public.ID, safefetch.Options{})
	require.NoError(t, err)
	require.Equal(t, AvailabilityStatusOK, res.Availability)
	require.EqualValues(t, 1, proxyCalls.Load())
}
