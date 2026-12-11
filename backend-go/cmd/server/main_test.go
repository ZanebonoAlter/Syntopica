//go:build !windows

// 进程级测试（sidecar-process-contract，design D11）：真编译并 spawn server 二进制，从 stdout
// 读生命周期事件、按事件报告的端口打 HTTP、验证退出码——端口 0、stdout 混排、退出码这类
// 跨进程时序只有真进程才测得出。
//
// 约束：
//   - 只面向 Linux / macOS 开发机（testcontainers + 真进程信号）：syscall.Kill 在 Windows 构建里
//     不存在，整文件经 build tag 排除，`go vet` / `go test` 在 Windows 下仍可编译
//   - -short 跳过整包：TestMain 不编译二进制，用例因 serverBin 为空而 Skip
//   - DB 只用 internal/platform/testutil 的 testcontainers 容器，DSN 经 DATABASE_DSN 注入子进程，
//     绝不指向开发库（🛑 DSN 安全红线）；SERVER_LISTEN_ADDR=127.0.0.1:0 永不触碰 5100
//   - 子进程 cwd 是临时目录 + configs/ 软链：logs/、data/ 等cwd 相对写入全部落在临时目录
//   - 内层 go build 的并行度随 GOFLAGS（树莓派上用 GOFLAGS=-p=2 跑本包）

package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/platform/testutil"
)

// serverBin 是 TestMain 编译出的 server 二进制路径；空表示未编译（-short）。
var serverBin string

func TestMain(m *testing.M) {
	flag.Parse() // testing.Short 依赖已解析的 flags
	dir, err := os.MkdirTemp("", "syntopica-server-bin-*")
	if err != nil {
		fmt.Fprintf(os.Stderr, "mkdir temp: %v\n", err)
		os.Exit(1)
	}
	if !testing.Short() {
		bin := filepath.Join(dir, "syntopica-server")
		cmd := exec.Command("go", "build", "-o", bin, "./cmd/server")
		cmd.Dir = backendRoot() // 测试 cwd 是 backend-go/cmd/server，模块根在上两级
		if out, err := cmd.CombinedOutput(); err != nil {
			fmt.Fprintf(os.Stderr, "go build ./cmd/server failed: %v\n%s", err, out)
			_ = os.RemoveAll(dir)
			os.Exit(1)
		}
		serverBin = bin
	}
	code := m.Run()
	_ = os.RemoveAll(dir)
	os.Exit(code)
}

func backendRoot() string {
	root, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		panic(err)
	}
	return root
}

// ── 3.1 listening → ready → /health 200 → /admin/shutdown → 退出码 0 ──

func TestProcessLifecycle(t *testing.T) {
	requireServerBin(t)
	p := spawnServer(t,
		"SERVER_LISTEN_ADDR=127.0.0.1:0",
		dbDSNEnv(t),
	)

	listening := p.waitFor(t, "listening", 10*time.Second)
	port := portOf(t, listening)
	require.NotZero(t, port, "端口 0 必须被系统分配为实际端口")
	// 量化声明「spawn → listening ≤ 1000ms」由 lab 实机脚本正式复算；这里只记录不作硬断言（机器负载不定）。
	t.Logf("spawn → listening after %s on port %d", time.Since(p.startedAt), port)

	ready := p.waitFor(t, "ready", 120*time.Second)
	require.Equal(t, port, portOf(t, ready), "ready 端口与 listening 一致")
	stages, ok := ready["stages"].(map[string]any)
	require.True(t, ok, "ready 必须带 stages 对象: %v", ready)
	require.NotEmpty(t, stages)
	for _, name := range []string{"db-connect", "listen", "automigrate", "migrate", "domain", "runtime"} {
		require.Contains(t, stages, name)
	}
	t.Logf("spawn → ready after %s; stages=%v", time.Since(p.startedAt), stages)

	base := fmt.Sprintf("http://127.0.0.1:%d", port)
	code, _, body := getJSON(t, base+"/health")
	require.Equal(t, http.StatusOK, code, "就绪后 /health 200")
	require.Equal(t, "ready", body["state"])
	require.Equal(t, "ready", body["status"])
	require.Equal(t, "external", body["pg"])
	require.Equal(t, "connected", body["database"])

	code, _, body = postJSON(t, base+"/admin/shutdown", "application/json", `{"reason":"test"}`)
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, true, body["accepted"])

	requestedAt := time.Now()
	exitCode, err := p.waitExit(t, 10*time.Second)
	require.NoError(t, err, "优雅关停必须以退出码 0 结束（stderr:\n%s）", p.stderr.String())
	require.Equal(t, 0, exitCode)
	took := time.Since(requestedAt)
	require.LessOrEqual(t, took, 10*time.Second)
	t.Logf("shutdown → exit 0 after %s", took)

	require.ElementsMatch(t, []string{"start", "done"}, p.shutdownSteps(),
		"关停序列各输出一行 shutdown 事件")
	for _, ev := range p.eventsOf("shutdown") {
		require.Equal(t, "http:test", ev["reason"])
	}
	require.True(t, dialFails(base), "退出后端口必须已释放")
}

func stalledEmbeddedInitDB(t *testing.T) (dir string, env []string) {
	t.Helper()
	dir, bin := t.TempDir(), t.TempDir()
	script := `#!/bin/sh
pw="$(cat "${7#--pwfile=}")"
printf 'initdb running with %s\n' "$pw"
exec sleep 300
`
	for name, content := range map[string]string{"initdb": script, "postgres": "#!/bin/sh\nexit 9\n", "pg_ctl": "#!/bin/sh\nexit 9\n"} {
		require.NoError(t, os.WriteFile(filepath.Join(bin, name), []byte(content), 0o700))
	}
	return dir, []string{"SERVER_LISTEN_ADDR=127.0.0.1:0", "DATABASE_MODE=embedded",
		"SYNTOPICA_PG_BIN=" + bin, "SYNTOPICA_DATA_DIR=" + dir}
}

func TestProcessEmbeddedShutdownDuringInitDB(t *testing.T) {
	requireServerBin(t)
	dir, env := stalledEmbeddedInitDB(t)
	p := spawnServer(t, env...)
	listening := p.waitFor(t, "listening", 10*time.Second)
	names := p.eventNames()
	require.GreaterOrEqual(t, len(names), 2)
	require.Equal(t, []string{"stage", "listening"}, names[:2])
	stage := p.eventsOf("stage")[0]
	require.Equal(t, "pg_initdb", stage["stage"])
	logPath, ok := stage["log_path"].(string)
	require.True(t, ok)
	require.NotEmpty(t, logPath)
	require.Equal(t, filepath.Join(dir, "logs"), filepath.Dir(logPath))
	require.Eventually(t, func() bool {
		b, err := os.ReadFile(logPath)
		return err == nil && bytes.Contains(b, []byte("initdb running with [redacted password]"))
	}, 5*time.Second, 10*time.Millisecond)

	base := fmt.Sprintf("http://127.0.0.1:%d", portOf(t, listening))
	code, _, body := getJSON(t, base+"/health")
	require.Equal(t, http.StatusServiceUnavailable, code)
	require.Equal(t, "starting", body["status"])
	require.Equal(t, "pg_initdb", body["stage"])
	require.Contains(t, body, "stage_elapsed_ms")
	require.NotContains(t, body, "database")
	code, _, body = postJSON(t, base+"/admin/shutdown", "application/json", `{"reason":"test"}`)
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, true, body["accepted"])

	exitCode, err := p.waitExit(t, 5*time.Second)
	require.NoError(t, err)
	require.Equal(t, 0, exitCode)
	require.Empty(t, p.eventsOf("ready"))
	require.Equal(t, []string{"start", "done"}, p.shutdownSteps())
	require.NotContains(t, strings.Join(p.nonEventLines(), "\n"), "initdb running")
	b, err := os.ReadFile(logPath)
	require.NoError(t, err)
	secret, err := os.ReadFile(filepath.Join(dir, "pgpass"))
	require.NoError(t, err)
	require.NotContains(t, string(b), strings.TrimSpace(string(secret)))
	require.NotContains(t, fmt.Sprint(stage), strings.TrimSpace(string(secret)))
}

func TestProcessEmbeddedMissingPostgresLogsBeforeExit(t *testing.T) {
	requireServerBin(t)
	dir, bin := t.TempDir(), t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(bin, "postgres"), []byte("#!/bin/sh\nexit 9\n"), 0o700))
	p := spawnServer(t, "SERVER_LISTEN_ADDR=127.0.0.1:0", "DATABASE_MODE=embedded",
		"SYNTOPICA_PG_BIN="+bin, "SYNTOPICA_DATA_DIR="+dir)

	code, err := p.waitExit(t, 10*time.Second)
	require.Error(t, err)
	require.Equal(t, 1, code)
	require.Equal(t, []string{"stage"}, p.eventNames())
	stage := p.eventsOf("stage")[0]
	require.Equal(t, "pg_initdb", stage["stage"])
	logPath, ok := stage["log_path"].(string)
	require.True(t, ok)
	require.NotEmpty(t, logPath)
	files, err := filepath.Glob(filepath.Join(dir, "logs", "sidecar-*.log"))
	require.NoError(t, err)
	require.Equal(t, []string{logPath}, files)
	b, err := os.ReadFile(logPath)
	require.NoError(t, err)
	require.Contains(t, string(b), "Failed to locate embedded PostgreSQL")
	require.NotContains(t, p.stderr.String(), "Failed to locate embedded PostgreSQL")
}

func TestBundledPostgresSource(t *testing.T) {
	for _, tc := range []struct {
		name, mode, envDSN string
		found, lookup      bool
	}{
		{name: "external", mode: "external", found: true},
		{name: "auto explicit DSN", mode: "auto", envDSN: "host=127.0.0.1", found: true},
		{name: "auto no env DSN", mode: "auto", found: true, lookup: true},
		{name: "auto prefers external if missing", mode: "auto", lookup: true},
		{name: "embedded overrides env DSN", mode: "embedded", envDSN: "host=127.0.0.1", found: true, lookup: true},
		{name: "embedded missing binaries", mode: "embedded", lookup: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			called := false
			dir, err := bundledPostgres(tc.mode, tc.envDSN, func() (string, error) {
				called = true
				if tc.found {
					return "/fake/bin", nil
				}
				return "", fmt.Errorf("binary missing")
			})
			require.Equal(t, tc.lookup, called)
			if tc.lookup && tc.found {
				require.Equal(t, "/fake/bin", dir)
			} else {
				require.Empty(t, dir)
			}
			if tc.lookup && !tc.found {
				require.ErrorContains(t, err, "binary missing")
			} else {
				require.NoError(t, err)
			}
		})
	}
}

// ── degraded 期关停：listening 后、ready 前打 HTTP 并 POST /admin/shutdown（Scenario: 未就绪期间也可关停） ──

// RequestShutdown「请求先到 → 等 initDone → 拿到完整 runtime 再跑序列」路径的端到端验证
// （单测见 app.TestRequestShutdownDuringDegraded）：main 在阶段之间看到 started 后跳过后续阶段、
// 不发 ready 事件，SetupGracefulShutdown 关 initDone 后序列恰跑一次，进程退出码 0。
// 树莓派上 automigrate / domain 阶段要数秒，listening 后立刻打请求稳定落在 degraded 期。
func TestProcessShutdownWhileDegraded(t *testing.T) {
	requireServerBin(t)
	p := spawnServerWithShell(t,
		"SERVER_LISTEN_ADDR=127.0.0.1:0",
		dbDSNEnv(t),
	)

	listening := p.waitFor(t, "listening", 10*time.Second)
	base := fmt.Sprintf("http://127.0.0.1:%d", portOf(t, listening))

	// degraded：/health 503 + state=degraded + 非空 stage。
	// 前置条件是「degraded 窗口 > 一次 HTTP 往返」，快机器上初始化可能先跑完：200 分两种成因——
	// 已发 ready 事件 = 环境太快，degraded 期不可达，跳过；没有 ready 事件 = 就绪门没拦住，真回归。
	code, _, body := getJSON(t, base+"/health")
	if code == http.StatusOK {
		require.NotEmpty(t, p.eventsOf("ready"),
			"ready 前 /health 回 200 且未发 ready 事件：就绪门没拦住未初始化请求: %v", body)
		t.Skip("机器太快：ready 先于探测到达，degraded 窗口不可达")
	}
	require.Equal(t, http.StatusServiceUnavailable, code, "ready 前 /health 必须 503: %v", body)
	require.Equal(t, "degraded", body["state"])
	require.NotEmpty(t, body["stage"], "degraded 期 /health 必须带所处阶段名")
	t.Logf("degraded /health: stage=%v (%s after spawn)", body["stage"], time.Since(p.startedAt))

	// degraded：业务 API 与写请求 503 + Retry-After: 1；页面与静态资源放行，前端才能在初始化
	// 期间显示启动屏（包内库首启要等 initdb，embedded-postgres-runtime D11）。
	for _, path := range []string{"/api/tasks/status", "/api/feeds"} {
		code, header, body := getJSON(t, base+path)
		require.Equal(t, http.StatusServiceUnavailable, code, path)
		require.Equal(t, "1", header.Get("Retry-After"), path)
		require.Equal(t, "starting", body["error"], path)
		require.NotEmpty(t, body["stage"], path)
	}
	code, _, page := getJSON(t, base+"/")
	require.Equal(t, http.StatusOK, code, "未就绪期页面要放行: %v", page)
	require.Contains(t, page["raw"], "SHELL_MARKER")
	code, header, body := postJSON(t, base+"/", "application/json", `{}`)
	require.Equal(t, http.StatusServiceUnavailable, code, "未就绪期写请求照拦")
	require.Equal(t, "1", header.Get("Retry-After"))
	require.Equal(t, "starting", body["error"])

	// SPA 兜底挂着时系统路由也不能被吞（review R-14）：非 JSON 的关停请求必须 415，而不是拿到 index.html 的 200。
	code, _, _ = postJSON(t, base+"/admin/shutdown", "text/plain", "")
	require.Equal(t, http.StatusUnsupportedMediaType, code, "SPA 兜底不得吞掉 /admin/shutdown")

	// degraded：关停端点不被就绪门拦 → 200；main 跑完当前阶段后才到 SetupGracefulShutdown，
	// 所以退出上界比 ready 后关停（10s）宽。
	code, _, body = postJSON(t, base+"/admin/shutdown", "application/json", `{"reason":"test"}`)
	require.Equal(t, http.StatusOK, code, "degraded 期关停请求必须被放行: %v", body)
	require.Equal(t, true, body["accepted"])
	requestedAt := time.Now()
	exitCode, err := p.waitExit(t, 30*time.Second)
	require.NoError(t, err, "degraded 期关停必须是优雅关停（退出码 0，stderr:\n%s）", p.stderr.String())
	require.Equal(t, 0, exitCode)
	t.Logf("degraded shutdown → exit 0 after %s", time.Since(requestedAt))

	require.ElementsMatch(t, []string{"start", "done"}, p.shutdownSteps(),
		"关停序列各输出一行 shutdown 事件")
	for _, ev := range p.eventsOf("shutdown") {
		require.Equal(t, "http:test", ev["reason"])
	}
	require.Empty(t, p.eventsOf("ready"), "degraded 期已请求关停：不得置 ready、不得发 ready 事件")
	require.True(t, dialFails(base), "退出后端口必须已释放")
}

// ── 3.3 红线 8 回归：只读模式（无调度器）下状态端点 200 + 空集合，不得 5xx ──

func TestProcessReadOnly(t *testing.T) {
	requireServerBin(t)
	p := spawnServer(t,
		"SERVER_LISTEN_ADDR=127.0.0.1:0",
		dbDSNEnv(t),
		"DEMO_READ_ONLY=1",
	)
	ready := p.waitFor(t, "ready", 120*time.Second)
	base := fmt.Sprintf("http://127.0.0.1:%d", portOf(t, ready))

	code, header, body := getJSON(t, base+"/api/tasks/status")
	require.Equal(t, http.StatusOK, code, "就绪后无调度器的状态端点必须 200（红线 8）: %v", body)
	require.Empty(t, header.Get("Retry-After"))
	require.Equal(t, true, body["success"])
	// tasks status 的「空集合」形态是零计数的队列对象（与 scheduler_handler_test 口径一致）。
	tasks, ok := body["data"].(map[string]any)
	require.True(t, ok, "data 应为对象，实际 %T", body["data"])
	require.Equal(t, float64(0), tasks["queue_size"])
	require.Equal(t, float64(0), tasks["active_tasks"])

	code, _, body = getJSON(t, base+"/api/schedulers/status")
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, true, body["success"])
	data, ok := body["data"].([]any)
	require.True(t, ok, "schedulers data 应为 JSON 数组，实际 %T", body["data"])
	require.Empty(t, data, "无调度器 → 空集合")

	code, _, body = postJSON(t, base+"/admin/shutdown", "application/json", `{"reason":"test"}`)
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, true, body["accepted"])
	exitCode, err := p.waitExit(t, 10*time.Second)
	require.NoError(t, err, "stderr:\n%s", p.stderr.String())
	require.Equal(t, 0, exitCode)
}

// ── D11 假父 pid：壳已不在 → sidecar 3 秒内走优雅关停自行退出 ──

func TestProcessParentWatch(t *testing.T) {
	requireServerBin(t)
	p := spawnServer(t,
		"SERVER_LISTEN_ADDR=127.0.0.1:0",
		dbDSNEnv(t),
		"DEMO_READ_ONLY=1",
		fmt.Sprintf("SYNTOPICA_PARENT_PID=%d", unusedPID(t)),
	)
	ready := p.waitFor(t, "ready", 120*time.Second)
	base := fmt.Sprintf("http://127.0.0.1:%d", portOf(t, ready))

	// 不发任何关停请求：ppid 与 SYNTOPICA_PARENT_PID 不一致，进程必须自行退出。
	readyAt := time.Now()
	exitCode, err := p.waitExit(t, 15*time.Second)
	require.NoError(t, err, "父进程监视触发的必须是优雅关停（退出码 0，stderr:\n%s）", p.stderr.String())
	require.Equal(t, 0, exitCode)
	took := time.Since(readyAt)
	// spec 口径「3 秒内自行退出」是主体断言；额外给 1s 退出探测余量：took 从测试进程读到 ready
	// 行起算、到 cmd.Wait 返回为止，中间还含 1 个监视 tick（1s）、四步序列、stdout/stderr 管道 EOF
	// 与 Wait 的返回延迟，以及多会话下的调度抖动——这些都不是服务端自身的关停耗时。
	// 超过 3s 但落在余量内只告警（环境抖动信号），超过 3s+1s 才判失败；实测毫秒始终打印。
	const specBound = 3 * time.Second
	const exitProbeSlack = time.Second
	if took > specBound {
		t.Logf("WARNING: self-exit took %d ms — over the 3s spec bound, within the %v exit-probe slack",
			took.Milliseconds(), exitProbeSlack)
	}
	require.LessOrEqual(t, took, specBound+exitProbeSlack,
		"父 pid 不一致须在 3 秒内自行退出（含 %v 退出探测余量），实际 %d ms", exitProbeSlack, took.Milliseconds())
	t.Logf("ready → self-exit after %d ms", took.Milliseconds())

	shutdowns := p.eventsOf("shutdown")
	require.Len(t, shutdowns, 2)
	for _, ev := range shutdowns {
		require.Equal(t, "parent-exited", ev["reason"])
	}
	require.True(t, dialFails(base))
}

func TestProcessParentPipeShutdownDuringInitDB(t *testing.T) {
	requireServerBin(t)
	_, env := stalledEmbeddedInitDB(t)
	stdin, writer, err := os.Pipe()
	require.NoError(t, err)
	defer func() { _ = stdin.Close(); _ = writer.Close() }()
	p := spawnServerIn(t, false, stdin, append(env, fmt.Sprintf("SYNTOPICA_PARENT_PID=%d", os.Getpid()))...)
	listening := p.waitFor(t, "listening", 10*time.Second)

	// 模拟壳在 initdb 期间退出。真实父进程还活着，PID 比较不能触发这次关停。
	require.NoError(t, writer.Close())
	code, err := p.waitExit(t, 5*time.Second)
	require.NoError(t, err)
	require.Equal(t, 0, code)
	require.Empty(t, p.eventsOf("ready"))
	require.Equal(t, []string{"start", "done"}, p.shutdownSteps())
	for _, ev := range p.eventsOf("shutdown") {
		require.Equal(t, "parent-exited", ev["reason"])
	}
	require.True(t, dialFails(fmt.Sprintf("http://127.0.0.1:%d", portOf(t, listening))))
}

// ── 子进程装置 ──

// sidecarProc 是被 spawn 的 server 子进程：stdout 逐行解析，带 event 字段的 JSON 行是
// 生命周期事件，其余行（配置打印等）原样留给诊断。
type sidecarProc struct {
	cmd       *exec.Cmd
	startedAt time.Time // cmd.Start 返回时刻；listening 延迟从这里量
	stderr    *lockedBuffer
	events    chan map[string]any
	waitCh    chan error
	readDone  chan struct{} // stdout 读到 EOF 时 close：在此之前的行都还没进 seen
	exited    bool          // waitCh 已被消费：进程已结束

	mu       sync.Mutex
	seen     []map[string]any
	nonEvent []string
}

// requireServerBin 在未编译二进制（-short）时跳过：必须在触碰 testutil 之前调用，
// 否则 -short 下仍会起 Docker 容器。
func requireServerBin(t *testing.T) {
	t.Helper()
	if serverBin == "" {
		t.Skip("requires building ./cmd/server (skipped under -short)")
	}
}

// dbDSNEnv 把子进程的 DATABASE_DSN 指向 testcontainers 容器（SetupTestDB 先建黄金 schema，
// -short 下自行 Skip；子进程的 AutoMigrate / 版本迁移因此在已迁移库上跑）。
func dbDSNEnv(t *testing.T) string {
	t.Helper()
	testutil.SetupTestDB(t)
	return "DATABASE_DSN=" + testutil.TestDBDSN(t)
}

// spawnServer 在临时 cwd（configs/ 软链到 backend-go/configs）里以给定 env 起一个 server。
// 测试结束前若进程仍在，Cleanup 强杀，不留孤儿。现有用例 stdin 不是管道，不走 EOF 监视。
func spawnServer(t *testing.T, env ...string) *sidecarProc {
	t.Helper()
	return spawnServerIn(t, false, nil, env...)
}

// spawnServerWithShell 同 spawnServer，但临时 cwd 里放一份最小前端壳（frontend/index.html）。
// 没有 frontend/ 时服务端不挂 SPA 兜底，「未就绪期页面放行」「兜底不吞系统路由」这些分支走不到。
func spawnServerWithShell(t *testing.T, env ...string) *sidecarProc {
	t.Helper()
	return spawnServerIn(t, true, nil, env...)
}

func spawnServerIn(t *testing.T, withShell bool, stdin *os.File, env ...string) *sidecarProc {
	t.Helper()
	cwd := t.TempDir()
	require.NoError(t, os.Symlink(filepath.Join(backendRoot(), "configs"), filepath.Join(cwd, "configs")))
	if withShell {
		require.NoError(t, os.MkdirAll(filepath.Join(cwd, "frontend"), 0o755))
		require.NoError(t, os.WriteFile(filepath.Join(cwd, "frontend", "index.html"),
			[]byte("<!doctype html><title>shell</title><div id=app>SHELL_MARKER</div>"), 0o600))
	}

	cmd := exec.Command(serverBin)
	cmd.Dir = cwd
	cmd.Env = childEnv(env...)
	if stdin != nil {
		cmd.Stdin = stdin
	}
	// 自建管道而非 StdoutPipe：os/exec 的 Wait 会关掉 StdoutPipe 的读端，进程退出后内核缓冲里
	// 剩下的最后几行（如 shutdown done，是退出前最后一行）可能还没被读走就丢；自己建的管道
	// Wait 不碰，读端一定能读到 EOF。代价是父子两端都得自己关。
	stdout, stdoutW, err := os.Pipe()
	require.NoError(t, err)
	cmd.Stdout = stdoutW
	p := &sidecarProc{
		cmd:      cmd,
		stderr:   &lockedBuffer{},
		events:   make(chan map[string]any, 64),
		waitCh:   make(chan error, 1),
		readDone: make(chan struct{}),
	}
	cmd.Stderr = p.stderr
	if err := cmd.Start(); err != nil {
		_ = stdout.Close()
		_ = stdoutW.Close()
		t.Fatalf("start server: %v", err)
	}
	// 父进程必须立刻关掉写端：留着它，读端永远等不到 EOF。
	require.NoError(t, stdoutW.Close())
	p.startedAt = time.Now()
	t.Cleanup(func() { p.killIfAlive() })

	go p.readStdout(stdout)
	go func() {
		werr := cmd.Wait()
		<-p.readDone // Wait 只说明进程退出；等 stdout 读到 EOF，事件才全部进 seen
		p.waitCh <- werr
	}()
	return p
}

// childEnv 复制当前环境但剔除会干扰子进程启动契约的键（绝不让子进程绑 5100 或连开发库），
// 再追加用例显式给出的 env。
func childEnv(extra ...string) []string {
	drop := map[string]bool{
		"SERVER_PORT":          true,
		"SERVER_LISTEN_ADDR":   true,
		"DATABASE_DSN":         true,
		"DATABASE_DRIVER":      true,
		"DATABASE_MODE":        true,
		"SYNTOPICA_PG_BIN":     true,
		"SYNTOPICA_DATA_DIR":   true,
		"DEMO_READ_ONLY":       true,
		"SYNTOPICA_PARENT_PID": true,
	}
	var env []string
	for _, kv := range os.Environ() {
		if k, _, _ := strings.Cut(kv, "="); !drop[k] {
			env = append(env, kv)
		}
	}
	return append(env, extra...)
}

func (p *sidecarProc) readStdout(r io.ReadCloser) {
	defer close(p.readDone)
	defer func() { _ = r.Close() }() // Wait 不再接管自建管道的读端
	scanner := bufio.NewScanner(r)
	for scanner.Scan() {
		p.consumeLine(strings.TrimRight(scanner.Text(), "\r"))
	}
}

// consumeLine 按消费方口径解析一行：能解析为 JSON 且带 event 字段 → 事件，否则普通输出。
func (p *sidecarProc) consumeLine(line string) {
	var ev map[string]any
	if json.Unmarshal([]byte(line), &ev) == nil && ev["event"] != nil {
		p.mu.Lock()
		p.seen = append(p.seen, ev)
		p.mu.Unlock()
		select {
		case p.events <- ev:
		default: // 无人消费也不阻塞子进程 stdout
		}
		return
	}
	p.mu.Lock()
	p.nonEvent = append(p.nonEvent, line)
	p.mu.Unlock()
}

// waitFor 等待下一个名为 event 的事件；进程先退出或超时则 Fatal（带 stdout 非事件行与 stderr）。
func (p *sidecarProc) waitFor(t *testing.T, event string, timeout time.Duration) map[string]any {
	t.Helper()
	deadline := time.After(timeout)
	for {
		select {
		case ev := <-p.events:
			if ev["event"] == event {
				return ev
			}
		case err := <-p.waitCh:
			p.exited = true
			t.Fatalf("server 在 %q 事件前退出: %v\n--- stdout 非事件行 ---\n%s\n--- stderr ---\n%s",
				event, err, strings.Join(p.nonEventLines(), "\n"), p.stderr.String())
		case <-deadline:
			t.Fatalf("等待 %q 事件超时 %v\n--- stdout 非事件行 ---\n%s\n--- stderr ---\n%s",
				event, timeout, strings.Join(p.nonEventLines(), "\n"), p.stderr.String())
		}
	}
}

// waitExit 等待进程退出并返回退出码（正常退出 0；被信号杀死返回 -1）。
func (p *sidecarProc) waitExit(t *testing.T, timeout time.Duration) (int, error) {
	t.Helper()
	select {
	case err := <-p.waitCh:
		p.exited = true
		if err == nil {
			return 0, nil
		}
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			return exitErr.ExitCode(), fmt.Errorf("server 退出异常: %w", err)
		}
		return -1, err
	case <-time.After(timeout):
		p.killIfAlive()
		return -1, fmt.Errorf("server 未在 %v 内退出\n--- stderr ---\n%s", timeout, p.stderr.String())
	}
}

func (p *sidecarProc) killIfAlive() {
	if p.exited {
		return
	}
	if p.cmd.Process != nil {
		_ = p.cmd.Process.Kill()
	}
}

func (p *sidecarProc) eventsOf(event string) []map[string]any {
	p.mu.Lock()
	defer p.mu.Unlock()
	var out []map[string]any
	for _, ev := range p.seen {
		if ev["event"] == event {
			out = append(out, ev)
		}
	}
	return out
}

func (p *sidecarProc) eventNames() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	names := make([]string, 0, len(p.seen))
	for _, ev := range p.seen {
		name, _ := ev["event"].(string)
		names = append(names, name)
	}
	return names
}

// shutdownSteps 按出现顺序返回 shutdown 事件的 step 字段。
func (p *sidecarProc) shutdownSteps() []string {
	var steps []string
	for _, ev := range p.eventsOf("shutdown") {
		step, _ := ev["step"].(string)
		steps = append(steps, step)
	}
	return steps
}

func (p *sidecarProc) nonEventLines() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]string(nil), p.nonEvent...)
}

// lockedBuffer 是并发安全的字节缓冲（exec 的拷贝 goroutine 写、测试 goroutine 在超时路径读）。
type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *lockedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func portOf(t *testing.T, ev map[string]any) int {
	t.Helper()
	f, ok := ev["port"].(float64)
	require.True(t, ok, "事件缺 port 字段: %v", ev)
	return int(f)
}

// unusedPID 返回一个确定不存在的进程号（kill(pid, 0) → ESRCH）。
func unusedPID(t *testing.T) int {
	t.Helper()
	for pid := 2147483646; pid > 0; pid -= 1000003 {
		if err := syscall.Kill(pid, 0); err == syscall.ESRCH {
			return pid
		}
	}
	t.Fatal("no unused pid found")
	return 0
}

func dialFails(base string) bool {
	conn, err := net.DialTimeout("tcp", strings.TrimPrefix(base, "http://"), 200*time.Millisecond)
	if err == nil {
		_ = conn.Close()
		return false
	}
	return true
}

// ── HTTP 辅助（环回直连，关代理） ──

func localClient() *http.Client {
	return &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{Proxy: nil}}
}

func getJSON(t *testing.T, url string) (int, http.Header, map[string]any) {
	t.Helper()
	return doRequest(t, http.MethodGet, url, "", nil)
}

func postJSON(t *testing.T, url, contentType, body string) (int, http.Header, map[string]any) {
	t.Helper()
	return doRequest(t, http.MethodPost, url, contentType, strings.NewReader(body))
}

func doRequest(t *testing.T, method, url, contentType string, body io.Reader) (int, http.Header, map[string]any) {
	t.Helper()
	req, err := http.NewRequest(method, url, body)
	require.NoError(t, err)
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	resp, err := localClient().Do(req)
	require.NoError(t, err)
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	parsed := map[string]any{}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		parsed["raw"] = string(raw)
	}
	return resp.StatusCode, resp.Header, parsed
}
