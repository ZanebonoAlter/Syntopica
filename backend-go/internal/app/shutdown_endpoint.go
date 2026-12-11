package app

import (
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

// requestShutdown 是 RequestShutdown 的 handler 适配形（丢弃 done 通道：handler 不等待序列）。
func requestShutdown(reason string) {
	RequestShutdown(reason)
}

// adminShutdownHandler 返回 POST /admin/shutdown 的 handler（环回 + JSON 两道闸）。
// 校验通过后先应答 200 {"accepted":true} 再 go request(reason)——srv.Shutdown 会等待
// 在途请求，handler 内同步关停会把自身响应卡到 5s 超时。request 在生产是 requestShutdown。
func adminShutdownHandler(request func(string)) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !isLoopbackAddr(c.Request.RemoteAddr) {
			c.AbortWithStatus(http.StatusForbidden)
			return
		}
		if !isJSONMediaType(c.GetHeader("Content-Type")) {
			c.AbortWithStatus(http.StatusUnsupportedMediaType)
			return
		}

		var body struct {
			Reason string `json:"reason"`
		}
		if err := c.ShouldBindJSON(&body); err != nil && !errors.Is(err, io.EOF) {
			c.AbortWithStatus(http.StatusBadRequest)
			return
		}

		c.JSON(http.StatusOK, gin.H{"accepted": true})

		reason := strings.TrimSpace(body.Reason)
		if reason == "" {
			reason = "unspecified"
		}
		go request("http:" + reason)
	}
}

// isLoopbackAddr 按连接对端地址（RemoteAddr）判定环回（127.0.0.0/8、::1），
// 不信任 X-Forwarded-For / c.ClientIP()。
func isLoopbackAddr(remoteAddr string) bool {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		return false
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// isJSONMediaType 判定 Content-Type 是否为 application/json（容忍 charset 等参数）。
func isJSONMediaType(contentType string) bool {
	mt, _, err := mime.ParseMediaType(contentType)
	if err != nil {
		return false
	}
	return mt == "application/json"
}
