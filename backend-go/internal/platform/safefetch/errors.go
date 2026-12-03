package safefetch

import (
	"errors"
	"fmt"
	"net"
	"time"
)

// 哨兵错误：调用方用 errors.Is 判定失败类别。
var (
	// ErrUnsupportedScheme 表示 URL（含重定向 Location 的目标）不是 http/https。
	ErrUnsupportedScheme = errors.New("safefetch: unsupported URL scheme (only http/https allowed)")

	// ErrPrivateAddress 表示解析出的目标 IP 落在默认拒绝网段（回环/RFC1918/
	// link-local/多播/保留段等）且未被 Options.AllowedIPs 显式授权。
	// 携带 IP 的具体类型为 *PrivateAddressError。
	ErrPrivateAddress = errors.New("safefetch: private or reserved address blocked")

	// ErrTooManyRedirects 表示重定向次数超过 Options.MaxRedirects。
	ErrTooManyRedirects = errors.New("safefetch: too many redirects")

	// ErrBodyTooLarge 表示响应体超过 Options.MaxBytes。
	ErrBodyTooLarge = errors.New("safefetch: response body exceeds size limit")

	// ErrTimeout 表示请求在 Options.Timeout 内未完成（连接/响应/读体任一阶段）。
	ErrTimeout = errors.New("safefetch: request timed out")
)

// PrivateAddressError 描述一次被拒绝的私网/保留地址访问。
// IP 仅供内部判断；Error 不输出 IP 或请求地址。
type PrivateAddressError struct {
	IP net.IP
}

func (e *PrivateAddressError) Error() string { return ErrPrivateAddress.Error() }

func (e *PrivateAddressError) Unwrap() error { return ErrPrivateAddress }

type timeoutError struct {
	cause  error
	budget time.Duration
}

func (e *timeoutError) Error() string        { return fmt.Sprintf("%s (budget %s)", ErrTimeout, e.budget) }
func (e *timeoutError) Is(target error) bool { return target == ErrTimeout }
func (e *timeoutError) Unwrap() error        { return e.cause }
