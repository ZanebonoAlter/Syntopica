package app

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/platform/config"
)

// 本文件覆盖 sidecar-process-contract 的 Go 单测层（design D11）：生命周期事件编码、
// 就绪门两态、关停端点闸门、RequestShutdown 幂等、父进程监视、随机端口监听。
// 真进程时序（stdout → 端口 → 退出码）见 cmd/server/main_test.go。

// ── 生命周期事件（Requirement: stdout 生命周期事件） ──

func TestLifecycleEmit(t *testing.T) {
	var buf bytes.Buffer
	orig := lifecycleWriter
	lifecycleWriter = &buf
	t.Cleanup(func() { lifecycleWriter = orig })

	// ready 的 stages 来自 StageTimer（main 的接法）；Stages 返回副本，改副本不影响计时器。
	tm := NewStageTimer()
	tm.Run("slow", func() { time.Sleep(5 * time.Millisecond) })
	tm.Run("fast", func() {})
	timings := tm.Stages()
	require.GreaterOrEqual(t, timings["slow"], int64(5))
	require.Contains(t, timings, "fast")
	timings["slow"] = 0
	require.NotZero(t, tm.Stages()["slow"], "Stages 返回副本，改副本不影响计时器")

	// 事件行之间夹杂普通输出（配置打印等）：消费方按行解析、忽略非事件行。
	fmt.Fprintln(&buf, "Config file not found, using defaults")
	EmitLifecycle("listening", map[string]any{"port": 5101})
	fmt.Fprintln(&buf, "[logging] 运行日志 → logs/app.log")
	EmitLifecycle("ready", map[string]any{"port": 5101, "stages": tm.Stages()})
	EmitLifecycle("shutdown", map[string]any{"step": "start", "reason": "http:window-close"})

	out := buf.String()
	require.True(t, strings.HasSuffix(out, "\n"), "每个事件以换行结尾")
	lines := strings.Split(strings.TrimSuffix(out, "\n"), "\n")
	require.Len(t, lines, 5, "每个事件独占一行")

	var events []map[string]any
	for _, line := range lines {
		var ev map[string]any
		if err := json.Unmarshal([]byte(line), &ev); err != nil || ev["event"] == nil {
			continue // 非事件行
		}
		events = append(events, ev)
	}
	require.Len(t, events, 3, "混排中恰有 3 个事件行")
	require.Equal(t, "listening", events[0]["event"])
	require.Equal(t, float64(5101), events[0]["port"])
	require.Equal(t, "ready", events[1]["event"])
	require.Equal(t, float64(5101), events[1]["port"], "ready 端口与 listening 一致")
	stages, ok := events[1]["stages"].(map[string]any)
	require.True(t, ok, "ready 必须带 stages 对象")
	require.GreaterOrEqual(t, stages["slow"], float64(5), "毫秒耗时以数字编码")
	require.Contains(t, stages, "fast")
	require.Equal(t, "shutdown", events[2]["event"])
	require.Equal(t, "start", events[2]["step"])
	require.Equal(t, "http:window-close", events[2]["reason"])
}

// ── 就绪门 + /health 两态（Requirement: 先监听后初始化；未就绪期间拒绝业务请求） ──

func TestReadinessGate(t *testing.T) {
	// 「415 不触发真实关停」断言读的是进程级控制器的 started：-count>1 重跑时前一轮关停用例
	// 会留下 started=true，须先复位，否则本用例只能在首轮过关。
	resetShutdownForTest()
	gate := NewReadinessGate()
	gate.SetStage("migrate")
	gate.SetDatabaseConnected()
	srv := httptest.NewServer(BuildBootstrapRouter(gate))
	t.Cleanup(srv.Close)
	client := newTestHTTPClient()

	// degraded：/health 503，state=degraded，stage 标明所处阶段。
	code, header, body := doJSON(t, client, http.MethodGet, srv.URL+"/health", "", nil)
	require.Equal(t, http.StatusServiceUnavailable, code)
	require.Equal(t, "degraded", body["state"])
	require.Equal(t, "migrate", body["stage"])
	require.Equal(t, "starting", body["status"])
	require.Equal(t, "connected", body["database"])
	require.Empty(t, header.Get("Retry-After"), "/health 自身就带状态语义，不需要 Retry-After")

	// degraded：/api 一律 503 + Retry-After: 1，不执行业务逻辑。
	code, header, body = doJSON(t, client, http.MethodGet, srv.URL+"/api/tasks/status", "", nil)
	require.Equal(t, http.StatusServiceUnavailable, code)
	require.Equal(t, "1", header.Get("Retry-After"))
	require.Equal(t, "starting", body["error"])
	require.Equal(t, "migrate", body["stage"])

	// degraded：页面与静态资源放行（前端要靠它显示启动屏）。这里没有 frontend/ 目录，
	// 放行后落到 bootstrap 路由的 404，而不是被门拦成 503。
	code, header, _ = doJSON(t, client, http.MethodGet, srv.URL+"/", "", nil)
	require.Equal(t, http.StatusNotFound, code)
	require.Empty(t, header.Get("Retry-After"))

	// degraded：写请求仍被拦（启动屏不能顺带改数据）。
	code, header, _ = doJSON(t, client, http.MethodPost, srv.URL+"/", "", nil)
	require.Equal(t, http.StatusServiceUnavailable, code)
	require.Equal(t, "1", header.Get("Retry-After"))

	// degraded：/admin/shutdown 不被就绪门拦截——故意用非 JSON 让它走到 handler 的 415，
	// 证明放行（被门拦会是 503）且不触发真实关停。
	code, header, _ = doJSON(t, client, http.MethodPost, srv.URL+"/admin/shutdown", "text/plain", strings.NewReader("x"))
	require.Equal(t, http.StatusUnsupportedMediaType, code)
	require.False(t, ShutdownRequested())

	// ready：/health 200 + state=ready，保留既有 status/database 字段。
	gate.SetReady()
	code, header, body = doJSON(t, client, http.MethodGet, srv.URL+"/health", "", nil)
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, "ready", body["state"])
	require.Equal(t, "ready", body["status"])
	require.Equal(t, "external", body["pg"])
	require.Equal(t, "connected", body["database"])
	require.NotContains(t, body, "stage")
	// ready：就绪门放行——bootstrap 路由没有业务路由，恢复 404 而非 503。
	for _, path := range []string{"/api/tasks/status", "/"} {
		code, header, _ = doJSON(t, client, http.MethodGet, srv.URL+path, "", nil)
		require.Equal(t, http.StatusNotFound, code, path)
		require.Empty(t, header.Get("Retry-After"), path)
	}
}

func TestEmbeddedHealthProgress(t *testing.T) {
	gate := NewEmbeddedReadinessGate()
	router := BuildBootstrapRouter(gate)
	poll := func(wantStatus int) map[string]any {
		t.Helper()
		resp := httptest.NewRecorder()
		router.ServeHTTP(resp, httptest.NewRequest(http.MethodGet, "/health", nil))
		require.Equal(t, wantStatus, resp.Code)
		var body map[string]any
		require.NoError(t, json.Unmarshal(resp.Body.Bytes(), &body))
		return body
	}
	for _, stage := range []string{"pg_initdb", "pg_start", "pg_database", "migrate"} {
		gate.SetStage(stage)
		first := poll(http.StatusServiceUnavailable)
		require.Equal(t, "starting", first["status"])
		require.Equal(t, stage, first["stage"])
		require.NotContains(t, first, "database")
		gate.SetStage(stage) // a repeated report must not reset elapsed
		time.Sleep(2 * time.Millisecond)
		second := poll(http.StatusServiceUnavailable)
		require.Greater(t, second["stage_elapsed_ms"].(float64), first["stage_elapsed_ms"].(float64))
	}
	gate.SetReady()
	require.Equal(t, map[string]any{
		"status": "ready", "state": "ready", "database": "connected", "pg": "embedded",
	}, poll(http.StatusOK))
}

// ── /admin/shutdown 两道闸（Requirement: 环回优雅关停端点） ──

func TestAdminShutdownGuard(t *testing.T) {
	var mu sync.Mutex
	var reasons []string
	request := func(reason string) {
		mu.Lock()
		defer mu.Unlock()
		reasons = append(reasons, reason)
	}
	called := func() []string {
		mu.Lock()
		defer mu.Unlock()
		return append([]string(nil), reasons...)
	}

	// 未就绪的门也必须放行该端点：按生产装配挂门。
	gate := NewReadinessGate()
	r := gin.New()
	r.Use(ReadinessMiddleware(gate))
	r.POST("/admin/shutdown", adminShutdownHandler(request))
	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)
	client := newTestHTTPClient()

	// 非环回（httptest.NewRecorder 的 RemoteAddr 是 192.0.2.1）→ 403，不触发关停。
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/admin/shutdown", strings.NewReader(`{"reason":"lan"}`))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	require.Equal(t, http.StatusForbidden, w.Code)
	require.Empty(t, called(), "非环回请求不得触发关停")

	// 环回非 JSON → 415，不触发关停。
	code, _, _ := doJSON(t, client, http.MethodPost, srv.URL+"/admin/shutdown", "text/plain", strings.NewReader("shutdown"))
	require.Equal(t, http.StatusUnsupportedMediaType, code)
	require.Empty(t, called(), "非 JSON 请求不得触发关停")

	// 环回 JSON 但 body 非法 → 400，不触发关停。
	code, _, _ = doJSON(t, client, http.MethodPost, srv.URL+"/admin/shutdown", "application/json", strings.NewReader("{not json"))
	require.Equal(t, http.StatusBadRequest, code)
	require.Empty(t, called())

	// 环回 JSON → 200 {"accepted":true}，再异步触发关停，reason 带 http: 前缀。
	code, _, body := doJSON(t, client, http.MethodPost, srv.URL+"/admin/shutdown", "application/json; charset=utf-8",
		strings.NewReader(`{"reason":" window-close "}`))
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, true, body["accepted"])
	require.Eventually(t, func() bool { return len(called()) == 1 }, time.Second, 10*time.Millisecond)
	require.Equal(t, []string{"http:window-close"}, called(), "reason 去空白并加 http: 前缀")

	// 空 body（EOF）视为合法：reason=unspecified。
	code, _, body = doJSON(t, client, http.MethodPost, srv.URL+"/admin/shutdown", "application/json", nil)
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, true, body["accepted"])
	require.Eventually(t, func() bool { return len(called()) == 2 }, time.Second, 10*time.Millisecond)
	require.Equal(t, "http:unspecified", called()[1])

	// 无 Content-Type 的简单请求（跨源 CSRF 形态）同样被 415 挡住。
	code, _, _ = doJSON(t, client, http.MethodPost, srv.URL+"/admin/shutdown", "", strings.NewReader(`{"reason":"csrf"}`))
	require.Equal(t, http.StatusUnsupportedMediaType, code)
	require.Len(t, called(), 2)
}

func TestIsLoopbackAddr(t *testing.T) {
	require.True(t, isLoopbackAddr("127.0.0.1:5000"))
	require.True(t, isLoopbackAddr("127.5.6.7:1"), "127.0.0.0/8 全段都是环回")
	require.True(t, isLoopbackAddr("[::1]:5000"))
	require.True(t, isLoopbackAddr("[::ffff:127.0.0.1]:5000"), "IPv4-mapped IPv6：双栈监听下 IPv4 环回客户端的形态之一")
	require.False(t, isLoopbackAddr("192.0.2.1:1234"))
	require.False(t, isLoopbackAddr("192.168.1.2:3"))
	require.False(t, isLoopbackAddr("no-port"))
	require.False(t, isLoopbackAddr(""))
}

// ── RequestShutdown 幂等：端点 + 信号 + 重复调用只跑一次序列（Scenario: 重复关停请求幂等） ──

func TestRequestShutdownOnce(t *testing.T) {
	f := newShutdownTestFixture(t)
	orig := lifecycleWriter
	lifecycleWriter = f.log
	t.Cleanup(func() { lifecycleWriter = orig })

	sigCh := make(chan os.Signal, 1)
	signalChanFactory = func() <-chan os.Signal { return sigCh }

	// 同一个 srv 上既挂 /admin/shutdown（真实 requestShutdown）又受信号路径控制。
	gr := gin.New()
	gr.POST("/admin/shutdown", adminShutdownHandler(requestShutdown))
	ts := startTestHTTPServer(t, gr)

	rec := &workersRecorder{}
	stopWorkersFn = rec.stop
	var regStops int32
	stopRegistryFn = func(*Runtime, time.Duration) { atomic.AddInt32(&regStops, 1) }
	// 卡住 ① HTTP 步：listener 保持打开，第二次端点请求与 SIGTERM 都确定性地落在
	// 「序列进行中」窗口；entered 证明序列已进入该步。
	holdHTTP := make(chan struct{})
	entered := make(chan struct{})
	shutdownHTTPStepFn = func(srv *http.Server) error {
		close(entered)
		<-holdHTTP
		ctx, cancel := context.WithTimeout(context.Background(), httpShutdownTimeout)
		defer cancel()
		return srv.Shutdown(ctx)
	}

	done := SetupGracefulShutdown(newFakeRuntime(&fakeScheduler{}), ts.srv)
	require.False(t, ShutdownRequested())

	client := newTestHTTPClient()
	code, _, body := doJSON(t, client, http.MethodPost, ts.addrURL()+"/admin/shutdown", "application/json",
		strings.NewReader(`{"reason":"window-close"}`))
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, true, body["accepted"])
	require.True(t, ShutdownRequested())
	select {
	case <-entered:
	case <-time.After(time.Second):
		t.Fatal("序列未进入 ① HTTP 步")
	}
	require.Equal(t, int32(0), atomic.LoadInt32(&regStops), "① 未放行前序列不得前进")

	// 序列进行中：第二次端点请求（仍 200）、SIGTERM 双发——都不得双跑。
	code, _, body = doJSON(t, client, http.MethodPost, ts.addrURL()+"/admin/shutdown", "application/json", nil)
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, true, body["accepted"])
	sigCh <- syscall.SIGTERM
	sigCh <- syscall.SIGTERM

	close(holdHTTP)
	limit := httpShutdownTimeout + registryShutdownTimeout + workersShutdownTimeout + time.Second
	select {
	case <-done:
	case <-time.After(limit):
		t.Fatal("释放 ① 后 done 必须有界关闭")
	}
	again := RequestShutdown("direct")
	select {
	case <-again:
	default:
		t.Fatal("重复调用必须返回同一个已关闭的 done")
	}

	require.Equal(t, int32(1), atomic.LoadInt32(&regStops), "② registry 恰一次")
	require.Equal(t, 1, rec.callCount(), "③ workers 恰一次")
	require.Equal(t, 1, countLines(f.log.String(), "shutdown steps:"), "汇总行恰好一行")
	require.True(t, dialFails(ts.addr, 100*time.Millisecond), "端口必须已摘除")
	// 生命周期事件：shutdown start/done 各一行（map 按 key 字典序编码），reason 是首个请求的（端点先到）。
	log := f.log.String()
	require.Equal(t, 1, countLines(log, `{"event":"shutdown","reason":"http:window-close","step":"start"}`))
	require.Equal(t, 1, countLines(log, `{"event":"shutdown","reason":"http:window-close","step":"done"}`))
	require.Equal(t, 2, countLines(log, `"event":"shutdown"`))
}

// ── degraded 期关停：请求先到、SetupGracefulShutdown 后到（Scenario: 未就绪期间也可关停） ──

// RequestShutdown 在 SetupGracefulShutdown 之前到达：started 立即置位（main 据此跳过后续
// 阶段），序列阻塞在 initDone 上；SetupGracefulShutdown 登记目标并关 initDone 后，序列醒来
// 对**登记的** rt 恰跑一次，done 有界关闭，事件 reason 是首个请求的。
//
// 注意 once.Do 同步跑完整个序列才返回：RequestShutdown 的返回值要等序列结束后才能拿到，
// 「SetupGracefulShutdown 之前 done 不关闭」只能对进程级控制器的 done 断言。
func TestRequestShutdownDuringDegraded(t *testing.T) {
	f := newShutdownTestFixture(t)
	orig := lifecycleWriter
	lifecycleWriter = f.log
	t.Cleanup(func() { lifecycleWriter = orig })

	// 不发真实信号：SetupGracefulShutdown 注册的信号通道是永不发送的假通道。
	signalChanFactory = func() <-chan os.Signal { return make(chan os.Signal, 1) }
	ts := startTestHTTPServer(t, okHandler)
	rec := &workersRecorder{}
	stopWorkersFn = rec.stop
	var regStops int32
	regRTs := make(chan *Runtime, 4)
	stopRegistryFn = func(r *Runtime, _ time.Duration) {
		atomic.AddInt32(&regStops, 1)
		regRTs <- r
	}

	// once.Do 内同步阻塞在 initDone 上，必须在独立 goroutine 里调。
	done := shutdown.done
	returned := make(chan (<-chan struct{}), 1)
	go func() { returned <- RequestShutdown("x") }()
	require.Eventually(t, ShutdownRequested, time.Second, time.Millisecond, "started 在请求到达时即置位，不等 initDone")
	select {
	case <-done:
		t.Fatal("SetupGracefulShutdown 之前 done 不得关闭")
	case <-time.After(50 * time.Millisecond):
	}
	select {
	case <-returned:
		t.Fatal("initDone 未关、序列未跑：RequestShutdown 不得返回")
	default:
	}
	require.Equal(t, int32(0), atomic.LoadInt32(&regStops), "initDone 未关：序列尚未开始")
	require.Zero(t, rec.callCount())
	require.Zero(t, countLines(f.log.String(), `"event":"shutdown"`), "序列未开始：无 shutdown 事件")

	// 此时尚未 SetupGracefulShutdown：登记的是这份 rt 与 srv，序列醒来必须作用于它们。
	rt := newFakeRuntime(&fakeScheduler{})
	done2 := SetupGracefulShutdown(rt, ts.srv)
	require.True(t, done == done2, "SetupGracefulShutdown 返回的 done 与首个请求的是同一个通道")
	limit := httpShutdownTimeout + registryShutdownTimeout + workersShutdownTimeout + time.Second
	select {
	case <-done:
	case <-time.After(limit):
		t.Fatal("SetupGracefulShutdown 后 done 必须有界关闭")
	}
	select {
	case got := <-returned:
		require.True(t, got == done, "RequestShutdown 返回的必须是同一个 done")
	case <-time.After(time.Second):
		t.Fatal("序列结束后 RequestShutdown 必须返回")
	}

	require.Equal(t, int32(1), atomic.LoadInt32(&regStops), "registry 步恰一次")
	require.Len(t, regRTs, 1)
	require.Same(t, rt, <-regRTs, "序列必须作用于 SetupGracefulShutdown 登记的 rt")
	require.Equal(t, 1, rec.callCount(), "workers 步恰一次")
	require.Equal(t, 1, countLines(f.log.String(), `{"event":"shutdown","reason":"x","step":"start"}`))
	require.Equal(t, 1, countLines(f.log.String(), `{"event":"shutdown","reason":"x","step":"done"}`))
	require.Equal(t, 2, countLines(f.log.String(), `"event":"shutdown"`))
	require.True(t, dialFails(ts.addr, 100*time.Millisecond), "端口必须已摘除")

	again := RequestShutdown("again")
	select {
	case <-again:
	default:
		t.Fatal("重复调用必须返回同一个已关闭的 done")
	}
	require.Equal(t, int32(1), atomic.LoadInt32(&regStops), "重复调用不得再跑序列")
}

// ── 父进程监视（Requirement: 父进程死亡自退出） ──

func TestWatchParent(t *testing.T) {
	f := newShutdownTestFixture(t)

	t.Run("ppid changes → exit", func(t *testing.T) {
		var ppid int32 = 100
		exit := make(chan string, 1)
		go watchParent(100, func() int { return int(atomic.LoadInt32(&ppid)) }, 5*time.Millisecond,
			func(reason string) { exit <- reason })
		atomic.StoreInt32(&ppid, 1) // 壳被杀 → 重挂 init/subreaper → ppid 必变
		select {
		case reason := <-exit:
			require.Equal(t, "parent-exited", reason)
		case <-time.After(2 * time.Second):
			t.Fatal("ppid 变化后必须触发 exit")
		}
	})

	t.Run("ppid unchanged → no exit", func(t *testing.T) {
		var ppid int32 = 100
		exit := make(chan string, 1)
		returned := make(chan struct{})
		go func() {
			defer close(returned)
			watchParent(100, func() int { return int(atomic.LoadInt32(&ppid)) }, 5*time.Millisecond,
				func(reason string) { exit <- reason })
		}()
		time.Sleep(60 * time.Millisecond) // ≥10 个 tick
		select {
		case reason := <-exit:
			t.Fatalf("ppid 未变不得退出，却收到 %q", reason)
		default:
		}
		select {
		case <-returned:
			t.Fatal("ppid 未变时监视必须持续运行")
		default:
		}
		atomic.StoreInt32(&ppid, 1) // 收尾：让监视 goroutine 自行退出
		select {
		case reason := <-exit:
			require.Equal(t, "parent-exited", reason)
		case <-time.After(2 * time.Second):
			t.Fatal("收尾阶段 ppid 变化后必须退出")
		}
		<-returned
	})

	t.Run("SYNTOPICA_PARENT_PID parsing", func(t *testing.T) {
		cases := map[string]int{
			"":     0,
			"123":  123,
			" 456": 456,
			"abc":  0,
			"0":    0,
			"-5":   0,
			"1.5":  0,
		}
		for raw, want := range cases {
			t.Setenv("SYNTOPICA_PARENT_PID", raw)
			require.Equal(t, want, ParentPID(), "SYNTOPICA_PARENT_PID=%q", raw)
		}
		// 非法值 → 记一条 Warn 并不监视（循环里各出现过一次；slog 文本编码会给 msg 加引号，
		// 只断言不含引号的片段）。未设置 / 合法值不记 Warn。
		log := f.log.String()
		require.Equal(t, 2, countLines(log, "is not an integer; parent watch disabled"), "abc / 1.5")
		require.Equal(t, 2, countLines(log, "must be positive; parent watch disabled"), "0 / -5")
		require.Equal(t, 4, countLines(log, "parent watch disabled"), "未设置 / 合法值不记 Warn")
	})
}

type stdinInfo struct {
	os.FileInfo
	mode os.FileMode
}

func (f stdinInfo) Mode() os.FileMode { return f.mode }

func TestShouldWatchParentPipe(t *testing.T) {
	for _, tc := range []struct {
		name string
		info os.FileInfo
		pid  int
		want bool
	}{
		{"壳传入管道", stdinInfo{mode: os.ModeNamedPipe | 0o600}, 42, true},
		{"管道但没设 PID", stdinInfo{mode: os.ModeNamedPipe}, 0, false},
		{"管道但 PID 无效", stdinInfo{mode: os.ModeNamedPipe}, -1, false},
		{"TTY 或空设备", stdinInfo{mode: os.ModeDevice | os.ModeCharDevice}, 42, false},
		{"普通文件", stdinInfo{mode: 0o600}, 42, false},
		{"没有文件信息", nil, 42, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			require.Equal(t, tc.want, shouldWatchParentPipe(tc.info, tc.pid))
		})
	}
}

// ── 监听地址与随机端口（Requirement: 监听地址可指定且支持随机端口） ──

func TestListenAddrRandomPort(t *testing.T) {
	newShutdownTestFixture(t) // ListenAndServe / RunServer 走进程级关停控制器

	// 未配置 ListenAddr 时保持既有 :<SERVER_PORT> 全接口行为；配置时优先。
	require.Equal(t, ":5100", config.ServerConfig{Port: "5100"}.ResolveListenAddr())
	require.Equal(t, "127.0.0.1:0", config.ServerConfig{Port: "5100", ListenAddr: "127.0.0.1:0"}.ResolveListenAddr())

	// 127.0.0.1:0 → 实际端口非 0、可服务、经 RunServer/RequestServer 正常关停。
	srv := &http.Server{Handler: okHandler}
	t.Cleanup(func() { _ = srv.Close() })
	sigCh := make(chan os.Signal, 1)
	signalChanFactory = func() <-chan os.Signal { return sigCh }
	ln, serveErr := ListenAndServe(srv, "127.0.0.1:0")
	require.NotNil(t, ln)
	addr := ln.Addr().String()
	port := ln.Addr().(*net.TCPAddr).Port
	require.NotZero(t, port, "端口 0 必须被系统分配为实际端口")
	require.True(t, strings.HasPrefix(addr, "127.0.0.1:"), "只绑环回: %s", addr)
	waitUntilServing(t, addr)

	done := SetupGracefulShutdown(nil, srv)
	runErr := make(chan error, 1)
	go func() { runErr <- RunServer(srv, done) }()
	RequestShutdown("test")
	select {
	case err := <-runErr:
		require.NoError(t, err, "done 关闭后 RunServer 返回 nil")
	case <-time.After(2 * time.Second):
		t.Fatal("RunServer 必须在 done 后返回")
	}
	require.True(t, dialFails(addr, 100*time.Millisecond))
	select {
	case err := <-serveErr:
		t.Fatalf("ErrServerClosed 不得上报为启动错误: %v", err)
	default:
	}

	// 监听失败（端口被占）：ln 为 nil、错误预置在通道——main 据此 Fatalf。
	occupied, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	t.Cleanup(func() { _ = occupied.Close() })
	ln2, errCh := ListenAndServe(&http.Server{Handler: okHandler}, occupied.Addr().String())
	require.Nil(t, ln2)
	select {
	case err := <-errCh:
		require.Error(t, err)
		require.False(t, strings.Contains(err.Error(), "http: Server closed"))
	case <-time.After(time.Second):
		t.Fatal("监听失败必须立即上报")
	}
}

// ── 测试辅助 ──

// resetShutdownForTest 重建进程级关停控制器：once / done 是幂等态，用例间必须复位
// （由 newShutdownTestFixture 调用）。
func resetShutdownForTest() {
	shutdown = newShutdownController()
}

// doJSON 发请求并把响应体解析为 JSON（非 JSON 体原样放进 body["raw"]）。返回码、头、体。
func doJSON(t *testing.T, client *http.Client, method, url, contentType string, body io.Reader) (int, http.Header, map[string]any) {
	t.Helper()
	var reader io.Reader
	if body != nil {
		raw, err := io.ReadAll(body)
		require.NoError(t, err)
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, url, reader)
	require.NoError(t, err)
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	resp, err := client.Do(req)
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

func (ts *testHTTPServer) addrURL() string { return "http://" + ts.addr }
