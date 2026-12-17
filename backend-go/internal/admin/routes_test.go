package admin

import (
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

// rework-ai-model-manager-and-nav-badges 2.1 / 2.3：新端点已注册，且与既有 /ai/models/:id、
// /ai/vendors/:id/test 路由共存（注册过程本身 panic 即冲突）。
func TestRegisterRoutesIncludesAIModelEndpoints(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	RegisterRoutes(router.Group("/api"))

	registered := map[string]bool{}
	for _, route := range router.Routes() {
		registered[route.Method+" "+route.Path] = true
	}
	for _, want := range []string{
		"POST /api/ai/models/:id/test",
		"GET /api/ai/model-catalog/lookup",
		"PUT /api/ai/models/:id",
		"POST /api/ai/vendors/:id/test",
	} {
		require.True(t, registered[want], want)
	}
}
