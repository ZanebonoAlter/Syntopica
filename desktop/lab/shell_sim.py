#!/usr/bin/env python3
"""shell_sim.py — 桌面壳（sidecar）进程协议的模拟壳与实机时序验收（0-3）.

场景：
  ready      — spawn → 按行解析 stdout 的 listening / ready 事件（各打毫秒数），
               listening 后立刻探一次 /health（看 degraded 两态），再用
               POST /admin/shutdown 收尾并验收退出码 0
  stop_http  — spawn → 就绪 → POST /admin/shutdown → 量「请求→进程退出」毫秒与退出码
  stop       — spawn → 就绪 → SIGTERM → 量「信号→进程退出」毫秒（既有场景，行为不变）
  orphan     — 中间进程拉起 sidecar（注入 SYNTOPICA_PARENT_PID=中间进程 pid）→
               SIGKILL 中间进程 → 由脚本自身断言 sidecar 3s 内消失

用法：python3 shell_sim.py <ready|stop_http|stop|orphan>
环境：
  SHELL_SIM_BIN  服务端二进制路径（缺省 ~/.syntopica/bench/server-bin）
所有场景都以 SERVER_LISTEN_ADDR=127.0.0.1:0 + DEMO_READ_ONLY=1 运行：随机端口不碰线上
后端，只读模式不启调度器（避免与线上后端双调度器）。其余环境原样继承，cwd 固定
desktop/lab/run，配置文件走缺省值（连本地 Docker 开发库）。
每次 spawn 的 stdout/stderr 覆盖写到 {RUN}/<场景>.log。
"""
import atexit, json, os, signal, subprocess, sys, threading, time
import urllib.error, urllib.request

RUN = os.path.expanduser('~/software/Syntopica/desktop/lab/run')
BIN = os.path.expanduser(os.environ.get('SHELL_SIM_BIN') or '~/.syntopica/bench/server-bin')
os.makedirs(RUN, exist_ok=True)

# design「可量化断言」表的复算口径
LISTENING_LIMIT_MS = 1000
READY_LIMIT_MS = 10900
SHUTDOWN_LIMIT_S = 20
ORPHAN_LIMIT_S = 3

STAGE_ORDER = ('db-connect', 'listen', 'automigrate', 'migrate', 'domain', 'runtime')
FAILURES = []      # 断言失败项
TRACKED = []       # [(标签, pid)]：本次脚本拉起的进程，收尾清理 / 残留判定都按 pid，绝不按名字


# ── 基础设施 ────────────────────────────────────────────────────────────────

def base_env():
    """sidecar 的进程环境：随机端口 + 只读；父监视由调用方显式加。"""
    env = dict(os.environ)
    env['SERVER_LISTEN_ADDR'] = '127.0.0.1:0'
    env['DEMO_READ_ONLY'] = '1'
    env.pop('SYNTOPICA_PARENT_PID', None)   # 不让外部环境误开父监视（仅 orphan 场景显式注入）
    return env


def parse_event(text):
    """只认带 event 字段的 JSON 行；普通日志行一律忽略。"""
    s = text.strip()
    if not s.startswith('{') or '"event"' not in s:
        return None
    try:
        payload = json.loads(s)
    except Exception:
        return None
    return payload if isinstance(payload, dict) and 'event' in payload else None


class Stream:
    """按行读子进程 stdout：给每行打到达时刻、落 {RUN}/{tag}.log、供事件等待。"""

    def __init__(self, proc, tag, t0):
        self.proc, self.tag, self.t0 = proc, tag, t0
        self.lock = threading.Lock()
        self.lines = []                     # [(steady_time, text)]
        self._log = open(f'{RUN}/{tag}.log', 'w')
        threading.Thread(target=self._pump, daemon=True).start()

    def _pump(self):
        for raw in self.proc.stdout:
            text = raw.decode('utf-8', 'replace').rstrip('\r\n')
            with self.lock:
                self.lines.append((time.monotonic(), text))
                self._log.write(text + '\n')
                self._log.flush()

    def snapshot(self):
        with self.lock:
            return list(self.lines)

    def wait_event(self, name, timeout):
        """等某个事件行，返回 (相对 spawn 的毫秒, payload)；超时 None。"""
        deadline = time.monotonic() + timeout
        idx = 0
        while True:
            snap = self.snapshot()
            while idx < len(snap):
                t, text = snap[idx]
                idx += 1
                payload = parse_event(text)
                if payload and payload.get('event') == name:
                    return (t - self.t0) * 1000, payload
            if time.monotonic() >= deadline:
                return None
            time.sleep(0.02)

    def raw_events(self, name):
        out = []
        for _, text in self.snapshot():
            payload = parse_event(text)
            if payload and payload.get('event') == name:
                out.append(text.strip())
        return out

    def tail(self, n=12):
        return [text for _, text in self.snapshot()][-n:]


def spawn(tag, extra_env=None):
    env = base_env()
    env.update(extra_env or {})
    t0 = time.monotonic()
    proc = subprocess.Popen([BIN], cwd=RUN, env=env, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, start_new_session=True)
    TRACKED.append((tag, proc.pid))
    return proc, Stream(proc, tag, t0), t0


def http(method, url, body=None, timeout=5):
    """返回 (状态码 or None, 响应体文本)。4xx/5xx 也当正常结果返回。"""
    data = None
    headers = {}
    if body is not None:
        data = json.dumps(body).encode()
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:
        return None, f'{type(e).__name__}: {e}'


def proc_state(pid):
    """'gone' / /proc 里的单字母状态（R/S/Z…）。僵尸（Z）视为已终止。"""
    try:
        with open(f'/proc/{pid}/stat') as f:
            raw = f.read()
    except FileNotFoundError:
        return 'gone'
    except OSError:
        return 'gone'
    return raw[raw.rfind(')') + 2:].split()[0]


def terminated(pid):
    """已退出：/proc 条目消失，或仅剩僵尸态（死而未被回收，不再跑代码）。"""
    return proc_state(pid) in ('gone', 'Z')


def force_kill(pid, wait=2.0):
    if terminated(pid):
        return
    try:
        os.kill(pid, signal.SIGKILL)
    except OSError:
        return
    deadline = time.monotonic() + wait
    while time.monotonic() < deadline and not terminated(pid):
        time.sleep(0.05)


def wait_exit(proc, timeout):
    try:
        return proc.wait(timeout=timeout), True
    except subprocess.TimeoutExpired:
        return None, False


def check(ok, label, detail=''):
    print(('✅ ' if ok else '❌ ') + label + (f' — {detail}' if detail else ''))
    if not ok:
        FAILURES.append(label)


def gone_within(pid, limit_s):
    """轮询 pid 消失（含僵尸态），返回毫秒数或 None（超限）。"""
    t0 = time.monotonic()
    while time.monotonic() - t0 < limit_s:
        if proc_state(pid) in ('gone', 'Z'):
            return (time.monotonic() - t0) * 1000
        time.sleep(0.02)
    return None


def assert_no_residual(label, pid):
    state = proc_state(pid)
    check(state in ('gone', 'Z'), f'无残留进程：{label} pid {pid} 已消失',
          f'/proc 状态 {state}' if state not in ('gone', 'Z') else
          ('僵尸态，已被 init 回收' if state == 'Z' else ''))


def dump_tail(stream, n=12):
    print(f'   日志尾部（{RUN}/{stream.tag}.log）：')
    for line in stream.tail(n):
        print(f'   │ {line[:200]}')


def wait_ready_event(stream, timeout=90):
    ev = stream.wait_event('ready', timeout)
    if ev is None:
        print(f'❌ {timeout}s 内没等到 ready 事件')
        dump_tail(stream)
    return ev


def shutdown_request(port, reason):
    t0 = time.monotonic()
    code, body = http('POST', f'http://127.0.0.1:{port}/admin/shutdown', {'reason': reason})
    return t0, code, body


def finish():
    """清理 + 退出码。断言失败 → 1；顺带把仍然活着的自有进程 SIGKILL 掉并明示。"""
    for label, pid in TRACKED:
        if not terminated(pid):
            print(f'⚠️  收尾清理：{label} pid {pid} 仍存活，已 SIGKILL')
            force_kill(pid)
    if FAILURES:
        print(f'\n❌ 断言失败 {len(FAILURES)} 项：' + '；'.join(FAILURES))
        sys.exit(1)
    print('\n✅ 全部断言通过')
    sys.exit(0)


def print_stages(stages):
    parts, total = [], 0
    for name in STAGE_ORDER:
        if name in stages:
            ms = stages[name]
            total += ms
            parts.append(f'{name}={ms}ms')
    for name, ms in sorted(stages.items()):
        if name not in STAGE_ORDER:
            total += ms
            parts.append(f'{name}={ms}ms')
    print(f'   stages: {" ".join(parts)}（合计 {total}ms）')
    return total


# ── 场景：ready ────────────────────────────────────────────────────────────

def scene_ready():
    print(f'▶ 场景 ready（BIN={BIN}，DEMO_READ_ONLY=1，SERVER_LISTEN_ADDR=127.0.0.1:0）')
    proc, stream, _ = spawn('ready')

    ev = stream.wait_event('listening', 30)
    if ev is None:
        check(False, 'listening 事件（30s 超时）')
        dump_tail(stream)
        finish()
    listening_ms, payload = ev
    port = payload.get('port')
    print(f'   listening：{listening_ms:.0f} ms（端口 {port}）')

    # listening 后立刻探 /health：预期 503 + degraded + stage（automigrate ~5s 的窗口）
    code, body = http('GET', f'http://127.0.0.1:{port}/health', timeout=3)
    print(f'   listening 后立刻 GET /health → HTTP {code} {body}')

    check(listening_ms <= LISTENING_LIMIT_MS,
          f'spawn → listening ≤ {LISTENING_LIMIT_MS}ms', f'实测 {listening_ms:.0f}ms')

    ev = wait_ready_event(stream)
    if ev is None:
        finish()
    ready_ms, payload = ev
    print(f'   ready：{ready_ms:.0f} ms（端口 {payload.get("port")}）')
    print_stages(payload.get('stages') or {})

    check(ready_ms <= READY_LIMIT_MS,
          f'spawn → ready ≤ {READY_LIMIT_MS}ms', f'实测 {ready_ms:.0f}ms')

    t_req, code, body = shutdown_request(port, 'lab-ready')
    print(f'   POST /admin/shutdown → HTTP {code} {body}')
    check(code == 200, 'shutdown 端点返回 200')
    exit_code, done = wait_exit(proc, SHUTDOWN_LIMIT_S)
    if not done:
        check(False, f'关停 {SHUTDOWN_LIMIT_S}s 内退出', '超时，已 kill')
        proc.kill()
        finish()
    dt = (time.monotonic() - t_req) * 1000
    print(f'   shutdown 请求 → 进程退出：{dt:.0f} ms（退出码 {exit_code}）')
    check(exit_code == 0, '退出码 0', f'实测 {exit_code}')
    check(dt <= SHUTDOWN_LIMIT_S * 1000, f'shutdown → 退出 ≤ {SHUTDOWN_LIMIT_S}s', f'实测 {dt:.0f}ms')
    for line in stream.raw_events('shutdown'):
        print(f'   事件：{line}')
    assert_no_residual('ready 场景服务端', proc.pid)
    finish()


# ── 场景：stop_http ────────────────────────────────────────────────────────

def scene_stop_http():
    print(f'▶ 场景 stop_http（BIN={BIN}，DEMO_READ_ONLY=1）')
    proc, stream, _ = spawn('stop_http')

    ev = stream.wait_event('listening', 30)
    if ev is None:
        check(False, 'listening 事件（30s 超时）')
        dump_tail(stream)
        finish()
    port = ev[1].get('port')
    ev = wait_ready_event(stream)
    if ev is None:
        finish()
    print(f'   ready：{ev[0]:.0f} ms（端口 {port}）')

    t_req, code, body = shutdown_request(port, 'lab-stop-http')
    print(f'   POST /admin/shutdown → HTTP {code} {body}')
    check(code == 200, 'shutdown 端点返回 200', body[:160])

    exit_code, done = wait_exit(proc, SHUTDOWN_LIMIT_S + 5)
    if not done:
        check(False, f'关停 {SHUTDOWN_LIMIT_S}s 内退出', '超时，已 kill')
        proc.kill()
        finish()
    dt = (time.monotonic() - t_req) * 1000
    print(f'   shutdown 请求 → 进程退出：{dt:.0f} ms（退出码 {exit_code}）')

    for line in stream.raw_events('shutdown'):
        print(f'   事件：{line}')
    check(len(stream.raw_events('shutdown')) == 2, '关停序列输出 start / done 各一行',
          f'实测 {len(stream.raw_events("shutdown"))} 行')
    check(exit_code == 0, '退出码 0', f'实测 {exit_code}')
    check(dt <= SHUTDOWN_LIMIT_S * 1000, f'shutdown → 退出 ≤ {SHUTDOWN_LIMIT_S}s', f'实测 {dt:.0f}ms')
    assert_no_residual('stop_http 场景服务端', proc.pid)
    finish()


# ── 场景：stop（SIGTERM，既有行为不变）────────────────────────────────────

def scene_stop():
    print(f'▶ 场景 stop（BIN={BIN}，DEMO_READ_ONLY=1，SIGTERM）')
    # 运行日志走 logs/app.log（stdout 只有事件行），先记偏移量，退出后只读本次新增的行。
    app_log = f'{RUN}/logs/app.log'
    offset = os.path.getsize(app_log) if os.path.exists(app_log) else 0
    proc, stream, _ = spawn('stop')

    ev = stream.wait_event('listening', 30)
    if ev is None:
        check(False, 'listening 事件（30s 超时）')
        dump_tail(stream)
        finish()
    port = ev[1].get('port')
    ev = wait_ready_event(stream)
    if ev is None:
        finish()
    print(f'   ready：{ev[0]:.0f} ms（端口 {port}）')
    time.sleep(0.5)  # 稳定态

    t0 = time.monotonic()
    os.kill(proc.pid, signal.SIGTERM)
    exit_code, done = wait_exit(proc, 120)
    if not done:
        check(False, 'SIGTERM 后 120s 内退出', '超时，已 kill')
        proc.kill()
        finish()
    dt = (time.monotonic() - t0) * 1000
    print(f'   SIGTERM → 进程退出：{dt:.0f} ms（退出码 {exit_code}）')
    check(exit_code == 0, '退出码 0', f'实测 {exit_code}')

    summary = []
    if os.path.exists(app_log) and os.path.getsize(app_log) >= offset:
        with open(app_log, 'rb') as f:
            f.seek(offset)
            for raw in f:
                text = raw.decode('utf-8', 'replace').strip()
                if 'shutdown steps' in text or 'Graceful shutdown completed' in text:
                    summary.append(text)
    for line in stream.raw_events('shutdown'):
        print(f'   事件：{line}')
    for line in summary[-4:]:
        print(f'   {line.strip()[:150]}')
    assert_no_residual('stop 场景服务端', proc.pid)
    finish()


# ── 场景：orphan（中间进程 → sidecar，SIGKILL 中间进程）────────────────────

def babysit():
    """中间进程：spawn sidecar 并把自身 pid 作为 SYNTOPICA_PARENT_PID 注入。

    只做两件事：报告 sidecar pid、把 sidecar 的 stdout 直连到 {RUN}/orphan.log
    （不走管道——中间进程被 SIGKILL 后管道断裂会让 sidecar 写 stdout 收到 SIGPIPE，
    那样测到的就不是「父死优雅自退」了）。然后等 sidecar 自行结束。
    """
    tag = 'orphan'
    log = open(f'{RUN}/{tag}.log', 'w')
    env = base_env()
    env['SYNTOPICA_PARENT_PID'] = str(os.getpid())
    proc = subprocess.Popen([BIN], cwd=RUN, env=env, stdout=log, stderr=subprocess.STDOUT,
                            start_new_session=True)
    print(json.dumps({'event': 'babysit', 'pid': proc.pid, 'self': os.getpid()}), flush=True)
    proc.wait()
    log.close()
    sys.exit(0)


def wait_log_event(tag, name, timeout):
    """轮询 {RUN}/<tag>.log 找事件行（跨进程：sidecar 的父进程是中间进程，stdout 落到文件）。"""
    path = f'{RUN}/{tag}.log'
    t0 = time.monotonic()
    while time.monotonic() - t0 < timeout:
        try:
            with open(path) as f:
                for text in f:
                    payload = parse_event(text)
                    if payload and payload.get('event') == name:
                        return payload
        except FileNotFoundError:
            pass
        time.sleep(0.02)
    return None


def scene_orphan():
    print(f'▶ 场景 orphan（BIN={BIN}；中间进程注入 SYNTOPICA_PARENT_PID=自身 pid）')
    env = base_env()
    env['SHELL_SIM_BIN'] = BIN
    baby = subprocess.Popen([sys.executable, os.path.abspath(__file__), '_babysit'],
                            cwd=RUN, env=env, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True)
    TRACKED.append(('orphan 中间进程', baby.pid))
    line = baby.stdout.readline()
    payload = parse_event(line)
    if not payload or 'pid' not in payload:
        check(False, '中间进程回报 sidecar pid', (line or '<无输出>').strip()[:200])
        dump_tail_text(baby.stdout)
        finish()
    sidecar_pid, middle_pid = payload['pid'], payload['self']
    TRACKED.append(('orphan sidecar', sidecar_pid))
    print(f'   中间进程 pid {middle_pid} → sidecar pid {sidecar_pid}（SYNTOPICA_PARENT_PID={middle_pid}）')

    listening = wait_log_event('orphan', 'listening', 30)
    if listening is None:
        check(False, 'sidecar listening 事件（30s 超时）')
        finish()
    port = listening.get('port')
    ready = wait_log_event('orphan', 'ready', 90)
    if ready is None:
        check(False, 'sidecar ready 事件（90s 超时）')
        finish()
    print(f'   sidecar 就绪（端口 {port}），SIGKILL 中间进程 pid {middle_pid}')

    t0 = time.monotonic()
    os.kill(middle_pid, signal.SIGKILL)
    baby.wait()                       # 回收中间进程，并拿到它自己的退出码
    print(f'   中间进程退出码 {baby.returncode}')
    ms = gone_within(sidecar_pid, ORPHAN_LIMIT_S)
    if ms is None:
        state = proc_state(sidecar_pid)
        check(False, f'SIGKILL 父进程后 sidecar ≤ {ORPHAN_LIMIT_S}s 消失',
              f'{ORPHAN_LIMIT_S}s 后 /proc 状态仍为 {state}')
        dump_tail_text(open(f'{RUN}/orphan.log'), 12)
        finish()
    print(f'   SIGKILL 中间进程 → sidecar 消失：{ms:.0f} ms（/proc 状态 {proc_state(sidecar_pid)}）')

    shutdown_lines = []
    with open(f'{RUN}/orphan.log') as f:
        for text in f:
            payload = parse_event(text)
            if payload and payload.get('event') == 'shutdown':
                shutdown_lines.append(text.strip())
    for text in shutdown_lines:
        print(f'   事件：{text}')
    check(ms <= ORPHAN_LIMIT_S * 1000, f'杀父 → sidecar 消失 ≤ {ORPHAN_LIMIT_S}s', f'实测 {ms:.0f}ms')
    check(any('"parent-exited"' in s for s in shutdown_lines),
          'sidecar 以 reason=parent-exited 优雅关停', f'实测 {len(shutdown_lines)} 行 shutdown 事件')
    assert_no_residual('orphan sidecar', sidecar_pid)
    assert_no_residual('orphan 中间进程', middle_pid)
    finish()


def dump_tail_text(src, n=12):
    lines = src.readlines() if hasattr(src, 'readlines') else []
    print(f'   日志尾部：')
    for text in [l.rstrip('\n') for l in lines][-n:]:
        print(f'   │ {text[:200]}')


SCENES = {'ready': scene_ready, 'stop_http': scene_stop_http, 'stop': scene_stop,
          'orphan': scene_orphan}

if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '_babysit':
        babysit()
    scene = sys.argv[1] if len(sys.argv) > 1 else 'ready'
    if scene not in SCENES:
        sys.exit(f'未知场景 {scene!r}；可选：{", ".join(SCENES)}')
    atexit.register(lambda: [force_kill(pid) for _, pid in TRACKED if not terminated(pid)])
    SCENES[scene]()
