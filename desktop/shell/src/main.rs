#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Syntopica 桌面壳（远程 + 本地模式）。
//!
//! 远程模式：窗口装载服务端已托管的 SPA（同源 `/api`），远端不可达时加载本地失败页。
//! 本地模式：spawn sidecar 二进制、解析 stdout 生命周期事件、就绪后导航并显示窗口；
//!   关窗先隐藏窗口，POST `/admin/shutdown` 并核对其受理应答（只认响应体 `accepted:true`），
//!   等其退出，超时强杀进程组，最后退出壳。
//! 平台适配：Linux 禁用 WebKitGTK 的 DMABUF 渲染器（否则整窗花屏）。

mod config;
mod nav;
mod sidecar;

use std::process::{Child, ChildStdin};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{RecvTimeoutError, Receiver};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use sidecar::{Decision, Event, LoopState, ShutdownPlan, Signal};
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri::webview::PageLoadEvent;

/// 启动探测超时：既要快（用户等窗口），又要容忍慢服务端。
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);
/// 生命周期事件续期的无事件超时，以及不受续期影响的就绪上限。
const READY_IDLE_TIMEOUT: Duration = Duration::from_secs(60);
const READY_MAX_WAIT: Duration = Duration::from_secs(180);
const SIDECAR_LOG_PATH_ENV: &str = "SYNTOPICA_SIDECAR_LOG_PATH";
/// 强杀后等 `Exited` 回流的宽限；到期直接按「启动超时」收尾。
const KILL_GRACE: Duration = Duration::from_secs(5);
/// 关窗时给 sidecar 发关停请求的超时（失败只记日志）。
const SHUTDOWN_HTTP_TIMEOUT: Duration = Duration::from_secs(5);
/// 关窗时等 sidecar 优雅退出的上限，超时强杀进程组。
/// 要盖住 Go 侧全部有界步骤的最坏情况再加余量：HTTP 5s + repair 10s + 调度器 30s + workers 10s
/// = 55s，之后才轮到停库（fast 12s + immediate 5s）。按原来的 30s，调度器那步一卡满，壳就会
/// 杀掉 Go 而数据库还留在后台（review R-27）。
const SHUTDOWN_WAIT_TIMEOUT: Duration = Duration::from_secs(90);
/// 端口未知时轮询句柄等 `listening` 补上端口的间隔。
const PORT_POLL_INTERVAL: Duration = Duration::from_millis(50);
/// ready 导航后等页面加载完成事件的上限：到期即兜底揭窗（显示 WebView 当前样子），
/// 不让「加载失败不发 Finished、sidecar 却还活着」把窗口永远藏着（单实例回调也有 shown 门闩，二次启动救不回来）。
const REVEAL_FALLBACK: Duration = Duration::from_secs(10);
const WINDOW_LABEL: &str = "main";

/// 关停序列防重入：`app.exit(0)` 会再次触发 `ExitRequested`，靠此标记只跑一次。
static SHUTTING_DOWN: AtomicBool = AtomicBool::new(false);

/// 首帧背景色 = 前端主题令牌（`front/app/assets/css/main.css` 的 --color-bg-base），改令牌需同步。
const THEME_BG_LIGHT: tauri::window::Color = tauri::window::Color(0xfa, 0xf7, 0xf2, 0xff);
const THEME_BG_DARK: tauri::window::Color = tauri::window::Color(0x08, 0x0c, 0x12, 0xff);

/// 运行中的 sidecar 在壳状态里的句柄：关停序列按 `port` 发请求、经 `child` 等退出 / 强杀；
/// `_parent_pipe` 在整个生命周期里握住边车 stdin 写端，壳退出时关闭它触发优雅关停。
struct SidecarHandle {
    port: Option<u16>,
    child: Arc<Mutex<Child>>,
    _parent_pipe: Option<ChildStdin>,
}

/// 本地模式揭窗门：ready 后的导航是异步的，首帧前屏上还是建窗占位的 `error.html`；
/// 期间不 show，等页面加载事件报「Finished 且是等的目标」才放行，`Finished` 迟迟不来则由兜底定时器放行。纯逻辑，可单测。
#[derive(Debug, Default, PartialEq, Eq)]
struct ShowGate {
    /// 导航已发出、等加载完成的目标地址；`None` = 没在等。
    awaiting: Option<String>,
    /// 每挂一次等待递增，作为该次等待的令牌：兜底定时器凭它判断自己是否已被 `Finished` / `cancel` / 新一次等待作废。
    generation: u64,
}

impl ShowGate {
    /// ready 导航已发出：记下目标，等加载完成；返回本次等待的令牌（兜底定时器用）。
    fn awaiting(&mut self, url: &str) -> u64 {
        self.awaiting = Some(url.to_string());
        self.generation += 1;
        self.generation
    }

    /// 页面加载事件：等的就是这个地址（按 origin 比，SPA 内部跳转也算）且已 Finished 才放行，放行一次后复位。
    /// 占位 `error.html` / 失败页自身的加载（`tauri://localhost` origin）不算。
    fn page_loaded(&mut self, finished: bool, url: &str) -> bool {
        if !finished {
            return false;
        }
        let matched = match &self.awaiting {
            Some(waiting) => tauri::Url::parse(url).is_ok_and(|loaded| same_origin(waiting, &loaded)),
            None => false,
        };
        if matched {
            self.awaiting = None;
        }
        matched
    }

    /// 兜底定时器到期来取揭窗权：门还在等这一代 → 撤掉等待（迟到的 `Finished` 不再重复揭窗）并返回 true；
    /// 已被 `Finished` / `cancel()` / 新一次等待作废则返回 false。
    fn claim_fallback(&mut self, token: u64) -> bool {
        if self.awaiting.is_some() && self.generation == token {
            self.awaiting = None;
            true
        } else {
            false
        }
    }

    /// 失败页直接显示：撤销挂着的揭窗等待。
    fn cancel(&mut self) {
        self.awaiting = None;
    }
}

/// 不再等页面加载完成（失败页直接显示 / 关停开始）：撤销挂着的揭窗等待。
/// 门撤掉后迟到的 `Finished` 与兜底定时器（`claim_fallback`）都不再揭窗。
fn cancel_reveal(gate: &Mutex<ShowGate>) {
    lock(gate).cancel();
}

/// 两个地址是否同 origin（scheme + host + port）；解析失败按不同处理。
fn same_origin(a: &str, b: &tauri::Url) -> bool {
    tauri::Url::parse(a).is_ok_and(|a| a.origin() == b.origin())
}

/// 跨线程共享的壳状态（tauri managed state）。
struct ManagedState {
    mode: config::Mode,
    sidecar: Arc<Mutex<Option<SidecarHandle>>>,
    /// 窗口是否已对用户可见（远程建窗即是；本地要到 ready 页面加载完成或失败页）。
    /// `on_page_load` 回调在建窗时注册、早于 `app.manage`，所以是共享句柄而不是裸字段。
    shown: Arc<AtomicBool>,
    /// 本地模式揭窗门（见 `ShowGate`）；远程模式不用。
    show_gate: Arc<Mutex<ShowGate>>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

#[tauri::command]
fn probe_server(app: AppHandle, window: tauri::WebviewWindow, url: String) -> Result<(), String> {
    let local = match &app.state::<ManagedState>().mode {
        config::Mode::Local(spec) => Some(spec.clone()),
        config::Mode::Remote(_) => None,
    };
    match local {
        Some(spec) => {
            // 本地模式忽略传入地址：sidecar 仍在跑（含未就绪）就继续等既有事件流，否则重拉（新随机端口）。
            // 「在跑」检查与 spawn 登记在 start_sidecar 里同一把锁内完成，并发「重试」只有第一个真正拉起。
            let sidecar = app.state::<ManagedState>().sidecar.clone();
            start_sidecar(window, app, sidecar, spec);
            Ok(())
        }
        None => probe_remote(&window, &url),
    }
}

fn probe_remote(window: &tauri::WebviewWindow, url: &str) -> Result<(), String> {
    match nav::probe(url, PROBE_TIMEOUT) {
        nav::Probe::Reachable => {
            let parsed = tauri::Url::parse(url).map_err(|e| format!("地址无效：{e}"))?;
            window.navigate(parsed).map_err(|e| format!("导航失败：{e}"))
        }
        other => Err(other.reason()),
    }
}

#[tauri::command]
fn set_server_url(app: AppHandle, window: tauri::WebviewWindow, url: String) -> Result<(), String> {
    // 本地模式的地址由 sidecar 决定，不走 shell.json；运行中切换模式归首启页切片。
    if matches!(app.state::<ManagedState>().mode, config::Mode::Local(_)) {
        return Err("本地模式下不能修改服务端地址；要连接远程服务请去掉 --local 后重新启动".to_string());
    }
    let normalized = config::normalize(&url)?.ok_or_else(|| "地址不能为空".to_string())?;
    config::save(&normalized)?;
    probe_server(app, window, normalized)
}

fn initial_url(resolved: &config::Resolved) -> WebviewUrl {
    let probe = nav::probe(&resolved.url, PROBE_TIMEOUT);
    if probe.is_ok() {
        if let Ok(url) = tauri::Url::parse(&resolved.url) {
            return WebviewUrl::External(url);
        }
    }
    let query = format!(
        "error.html?target={}&reason={}&source={}",
        nav::encode(&resolved.url),
        nav::encode(&probe.reason()),
        nav::encode(resolved.source.label()),
    );
    WebviewUrl::App(query.into())
}

/// 本地模式失败页 URL（复用既有 error.html，只换 reason 文案）。
fn local_error_url(target: &str, reason: &str) -> String {
    format!(
        "error.html?target={}&reason={}&source=",
        nav::encode(target),
        nav::encode(reason),
    )
}

/// 把本地失败页的相对路径/query 拼成可导航的 App URL（`tauri://localhost` / `http://tauri.localhost`）。
fn app_url(path_and_query: &str) -> tauri::Url {
    let origin = if cfg!(windows) || cfg!(target_os = "android") {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    tauri::Url::parse(&format!("{origin}/{path_and_query}")).expect("valid app URL")
}

/// 后台线程：spawn sidecar → 事件循环；就绪后导航 + 显示，失败 / 退出 / 超时走失败页。
/// 「在跑则不重拉」的检查、spawn 与句柄登记在同一把锁内完成（spawn 毫秒级，持锁可接受）：
/// 两次并发调用只有先拿到锁的那个真正拉起，另一个看到句柄已占就直接返回；spawn 失败句柄保持 `None`。
fn start_sidecar(
    window: tauri::WebviewWindow,
    app: AppHandle,
    sidecar: Arc<Mutex<Option<SidecarHandle>>>,
    spec: config::SidecarSpec,
) {
    std::thread::spawn(move || {
        let bin = spec.bin.display().to_string();
        let launched = {
            let mut slot = lock(&sidecar);
            if slot.is_some() {
                return;
            }
            let launched = sidecar::spawn_local(&spec.bin, &spec.cwd, spec.bundle_app.as_deref());
            match launched {
                Ok(mut launched) => {
                    *slot = Some(SidecarHandle {
                        port: None,
                        child: launched.child.clone(),
                        _parent_pipe: launched.parent_pipe.take(),
                    });
                    Ok(launched)
                }
                Err(error) => Err(error),
            }
            // 锁到此释放：fail 要再拿锁摘句柄
        };
        match launched {
            Ok(launched) => monitor(window, app, sidecar, launched, bin),
            Err(e) => {
                let _ = fail(&window, &app, &sidecar, &bin, &e.reason());
            }
        }
    });
}

/// 事件循环一步：迁移状态，并把端口同步进句柄。任何决策都先同步——`listening` 一到（ready 前）
/// 端口就能被关停序列取用，这段窗口关窗照常走 `/admin/shutdown`，而不是空等后强杀。
fn advance(state: &mut LoopState, sidecar: &Arc<Mutex<Option<SidecarHandle>>>, signal: Signal) -> Decision {
    let decision = sidecar::transition(state, signal);
    sync_handle(sidecar, state);
    decision
}

fn monitor(
    window: tauri::WebviewWindow,
    app: AppHandle,
    sidecar: Arc<Mutex<Option<SidecarHandle>>>,
    launched: sidecar::Sidecar,
    bin: String,
) {
    let mut state = LoopState::default();
    let log_path = std::env::var_os(SIDECAR_LOG_PATH_ENV)
        .filter(|path| !path.is_empty())
        .map(|path| path.to_string_lossy().into_owned());
    let mut startup = StartupWait::new(Instant::now(), log_path);
    loop {
        let Some(signal) = next_signal(&launched.events, &state, &mut startup) else {
            let reason = startup.exit_reason(&state, None);
            let _ = fail(&window, &app, &sidecar, &local_target(state.port, &bin), &reason);
            return;
        };
        match advance(&mut state, &sidecar, signal) {
            Decision::None => {}
            Decision::Navigate(url) => {
                if SHUTTING_DOWN.load(Ordering::SeqCst) {
                    return;
                }
                match tauri::Url::parse(&url) {
                    Ok(parsed) => {
                        // 不立即 show：WebView 导航是异步的，首帧前屏上还是占位 error.html。
                        // 窗口已可见（失败页「重试」）就保持可见；否则等页面加载完成再揭窗。
                        // 揭窗等待必须在 navigate 之前挂上：页面加载事件在 UI 线程派发，不能让 Finished
                        // 抢在挂等待之前（窗口会一直隐着）；navigate 失败由 fail() 撤销等待。
                        // Finished 迟迟不来（WebKitGTK 加载失败不发该事件而 sidecar 还活着）由兜底定时器揭窗。
                        let state = app.state::<ManagedState>();
                        let fallback_window = window.clone();
                        reveal_when_loaded(&state.show_gate, &state.shown, &url, move || {
                            let _ = fallback_window.show();
                        });
                        if let Err(e) = window.navigate(parsed) {
                            let reason = format!("启动失败（导航 {url} 失败：{e}）");
                            let _ = fail(&window, &app, &sidecar, &url, &reason);
                            return;
                        }
                    }
                    // `app_url` 由 u16 端口拼成，解析失败不可达；兜底日志避免窗口一直隐着
                    Err(e) => eprintln!("[shell] 就绪地址无效 {url}：{e}"),
                }
            }
            Decision::Kill => {
                sidecar::kill_process_group(&mut sidecar::lock_child(&launched.child));
                let _ = launched.events.recv_timeout(KILL_GRACE);
                let reason = startup.timeout_reason();
                let _ = fail(&window, &app, &sidecar, &local_target(state.port, &bin), &reason);
                return;
            }
            Decision::Fail(reason) => {
                let reason = startup.annotate(!state.ready, reason);
                let _ = fail(&window, &app, &sidecar, &local_target(state.port, &bin), &reason);
                return;
            }
        }
    }
}

struct StartupWait {
    idle_deadline: Instant,
    hard_deadline: Instant,
    last_event: Option<String>,
    log_path: Option<String>,
}

impl StartupWait {
    fn new(now: Instant, log_path: Option<String>) -> Self {
        Self {
            idle_deadline: now + READY_IDLE_TIMEOUT,
            hard_deadline: now + READY_MAX_WAIT,
            last_event: None,
            log_path,
        }
    }

    fn deadline(&self) -> Instant {
        self.idle_deadline.min(self.hard_deadline)
    }

    fn receive(&mut self, now: Instant, signal: Signal) -> Signal {
        if let Signal::Event(event) = &signal {
            // 已排队的事件也不能在截止时间后续期。
            if now >= self.deadline() {
                return Signal::Timeout;
            }
            self.idle_deadline = now + READY_IDLE_TIMEOUT;
            let label = match event {
                Event::Listening { .. } => "listening",
                Event::Ready { .. } => "ready",
                Event::Other { label, log_path } => {
                    if let Some(path) = log_path {
                        self.log_path = Some(path.clone());
                    }
                    label
                }
            };
            self.last_event = Some(label.to_owned());
        }
        signal
    }

    /// 就绪前边车自己退出的失败页文案：退出码之后带上最后收到的阶段或事件，用户不用翻控制台
    /// 就知道死在哪一步（review R-32）。
    fn exit_reason(&self, state: &LoopState, code: Option<i32>) -> String {
        self.annotate(!state.ready, sidecar::exit_reason(state, code))
    }

    fn timeout_reason(&self) -> String {
        let last_event = self.last_event.as_deref().unwrap_or("无（尚未收到事件）");
        let reason = format!("{}：最后阶段或事件：{last_event}", sidecar::STARTUP_TIMEOUT_REASON);
        self.annotate(false, reason)
    }

    /// 失败页的公共尾巴：日志路径只要知道就带上；`with_last_event` 为真时再带上最后收到的阶段
    /// 或事件（就绪后退出的 `last_event` 恒为 ready，没有信息量，不带）。
    fn annotate(&self, with_last_event: bool, reason: String) -> String {
        let mut reason = reason;
        if with_last_event {
            let last_event = self.last_event.as_deref().unwrap_or("无（尚未收到事件）");
            reason = format!("{reason}；最后阶段或事件：{last_event}");
        }
        match &self.log_path {
            Some(path) => format!("{reason}；sidecar 日志：{path}"),
            None => reason,
        }
    }
}

/// 就绪后不再应用启动期限。
fn next_signal(events: &Receiver<Signal>, state: &LoopState, startup: &mut StartupWait) -> Option<Signal> {
    if state.ready {
        return events.recv().ok();
    }
    let remaining = startup.deadline().saturating_duration_since(Instant::now());
    if remaining.is_zero() {
        return Some(Signal::Timeout);
    }
    match events.recv_timeout(remaining) {
        Ok(signal) => Some(startup.receive(Instant::now(), signal)),
        Err(RecvTimeoutError::Timeout) => Some(Signal::Timeout),
        Err(RecvTimeoutError::Disconnected) => None,
    }
}

/// 失败页目标：有端口显示环回地址，否则显示二进制路径。
fn local_target(port: Option<u16>, bin: &str) -> String {
    port.map(sidecar::app_url).unwrap_or_else(|| bin.to_string())
}

fn sync_handle(sidecar: &Arc<Mutex<Option<SidecarHandle>>>, state: &LoopState) {
    if let Some(handle) = lock(sidecar).as_mut() {
        handle.port = state.port;
    }
}

/// ready 导航发出前调用：窗口已可见（失败页「重试」）就保持可见；否则挂揭窗等待并起兜底定时器，
/// `Finished` 迟迟不来时由 `reveal` 显示 WebView 当前的样子。
fn reveal_when_loaded(
    gate: &Arc<Mutex<ShowGate>>,
    shown: &Arc<AtomicBool>,
    url: &str,
    reveal: impl FnOnce() + Send + 'static,
) {
    if shown.load(Ordering::SeqCst) {
        return;
    }
    let token = lock(gate).awaiting(url);
    spawn_reveal_fallback(gate.clone(), shown.clone(), token, REVEAL_FALLBACK, reveal);
}

/// 揭窗兜底：睡满 `timeout` 后门还在等这一代（`Finished` 没来、也没被取消）且窗口仍未显示，就揭窗。
/// 返回句柄供单测同步等待；生产路径直接丢弃（线程随壳退出）。
fn spawn_reveal_fallback(
    gate: Arc<Mutex<ShowGate>>,
    shown: Arc<AtomicBool>,
    token: u64,
    timeout: Duration,
    reveal: impl FnOnce() + Send + 'static,
) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        std::thread::sleep(timeout);
        if !lock(&gate).claim_fallback(token) {
            return;
        }
        // 失败页已显示 / Finished 刚揭过窗：不重复 show
        if shown.swap(true, Ordering::SeqCst) {
            return;
        }
        eprintln!("[shell] 页面加载完成事件 {timeout:?} 未到，兜底揭窗");
        reveal();
    })
}

/// 终态收尾：先摘掉句柄（失败页「重试」才会重拉），再导航失败页。失败页直接显示，不等加载完成。
fn fail(
    window: &tauri::WebviewWindow,
    app: &AppHandle,
    sidecar: &Arc<Mutex<Option<SidecarHandle>>>,
    target: &str,
    reason: &str,
) -> tauri::Result<()> {
    *lock(sidecar) = None;
    if SHUTTING_DOWN.load(Ordering::SeqCst) {
        return Ok(());
    }
    let state = app.state::<ManagedState>();
    cancel_reveal(&state.show_gate);
    window.navigate(app_url(&local_error_url(target, reason)))?;
    state.shown.store(true, Ordering::SeqCst);
    window.show()
}

/// 关窗 / 退出共用的收尾序列：隐藏窗口 → 优雅关停 sidecar（超时强杀）→ 退出壳。只跑一次。
/// 端口已知（含 listening 后、ready 前）直接发关停请求；端口未知先短等事件循环把端口同步进来，
/// 等不到就不发请求、只短等自然退出（此时无在途作业）再强杀，不空等满优雅关停上限。
/// 关停请求的受理结果只影响日志：未被接受（SPA 兜底的 200、非 2xx、读超时等）也照旧等进程退出、超时强杀。
fn run_shutdown(app: &AppHandle, window: &tauri::WebviewWindow) {
    if !SHUTTING_DOWN.swap(true, Ordering::SeqCst) {
        let _ = window.hide();
        // ready 后页面加载中收到退出请求时，sidecar 排空在途请求可能送来迟到的 `Finished`：
        // 先撤掉挂着的揭窗等待（与失败页 `fail()` 同一个 cancel），它和兜底定时器都不再揭窗。
        let state = app.try_state::<ManagedState>();
        if let Some(state) = &state {
            cancel_reveal(&state.show_gate);
        }
        if let Some(sidecar) = state.map(|s| s.sidecar.clone()) {
            // 只读不摘句柄：端口未知的短等期间，事件循环还要把 `listening` 的端口同步进来
            let (running, port, child) = {
                let slot = lock(&sidecar);
                match slot.as_ref() {
                    Some(handle) => (true, handle.port, Some(handle.child.clone())),
                    None => (false, None, None),
                }
            };
            let plan = match sidecar::shutdown_plan(running, port) {
                ShutdownPlan::AwaitPort => ShutdownPlan::Wait { post_to: await_port(&sidecar, sidecar::PORT_WAIT_TIMEOUT) },
                plan => plan,
            };
            if let (ShutdownPlan::Wait { post_to }, Some(child)) = (plan, child) {
                let wait = if let Some(port) = post_to {
                    // 200 不等于关停被接受（服务端 SPA 兜底会回 200 + index.html）：结果只决定日志，
                    // 等待 / 强杀计划不变。
                    let reply = sidecar::post_shutdown(port, SHUTDOWN_HTTP_TIMEOUT);
                    let followup =
                        sidecar::shutdown_followup(&reply, post_to, SHUTDOWN_WAIT_TIMEOUT);
                    eprintln!("[shell] {}", followup.note);
                    followup.wait
                } else {
                    sidecar::exit_wait_timeout(post_to, SHUTDOWN_WAIT_TIMEOUT)
                };
                wait_then_kill(&child, wait);
            }
            *lock(&sidecar) = None;
        }
    }
    app.exit(0);
}

/// 端口未知时的短等：轮询句柄，直到事件循环把 `listening` 的端口同步进来、或 sidecar 被摘掉（已退出）、或到期。
fn await_port(sidecar: &Arc<Mutex<Option<SidecarHandle>>>, timeout: Duration) -> Option<u16> {
    let deadline = Instant::now() + timeout;
    loop {
        let slot = lock(sidecar);
        let (running, port) = slot.as_ref().map_or((false, None), |h| (true, h.port));
        drop(slot);
        if !running || port.is_some() || Instant::now() >= deadline {
            return port;
        }
        std::thread::sleep(PORT_POLL_INTERVAL);
    }
}

/// 等 sidecar 退出，到期强杀进程组。
fn wait_then_kill(child: &Arc<Mutex<Child>>, timeout: Duration) {
    let mut child = sidecar::lock_child(child);
    if !sidecar::wait_timeout(&mut child, timeout) {
        eprintln!("[shell] sidecar {timeout:?} 内未退出，强杀进程组");
        sidecar::kill_process_group(&mut child);
    }
}

fn main() {
    // Linux（WebKitGTK）：DMABUF 零拷贝渲染在 Pi/Mesa 上整窗花屏；必须在建窗口前关闭。
    #[cfg(target_os = "linux")]
    std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");

    ensure_webview2();

    let args: Vec<String> = std::env::args().skip(1).collect();
    let mode = config::resolve(&args, config::Env::from_process(), config::load_saved());
    match &mode {
        config::Mode::Remote(r) => println!("[shell] target={} source={}", r.url, r.source.label()),
        config::Mode::Local(spec) => println!(
            "[shell] local mode, sidecar={} cwd={}",
            spec.bin.display(),
            spec.cwd.display()
        ),
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // 就绪前窗口是隐藏的：二次启动不提前揭窗（与远程模式「窗口未创建则静默」同口径）
            let hidden = app
                .try_state::<ManagedState>()
                .map_or(false, |s| !s.shown.load(Ordering::SeqCst));
            if hidden {
                return;
            }
            if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![probe_server, set_server_url])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let app = window.app_handle();
                match app.get_webview_window(WINDOW_LABEL) {
                    Some(wv) => run_shutdown(app, &wv),
                    None => app.exit(0),
                }
            }
        })
        .setup(move |app| {
            // 本地模式先建隐藏窗口（空白失败页占位），ready 前不 show
            let initial = match &mode {
                config::Mode::Remote(resolved) => initial_url(resolved),
                config::Mode::Local(_) => WebviewUrl::App("error.html".into()),
            };
            let shown = Arc::new(AtomicBool::new(false));
            let show_gate: Arc<Mutex<ShowGate>> = Arc::new(Mutex::new(ShowGate::default()));
            let builder = WebviewWindowBuilder::new(app, WINDOW_LABEL, initial)
                .title("Syntopica")
                .inner_size(1100.0, 720.0)
                .min_inner_size(900.0, 600.0)
                // 隐窗创建→按系统主题定底色→（远程立即 / 本地就绪页加载完成后）再显示，避免深色系统白闪首帧。
                .visible(false)
                .background_color(THEME_BG_LIGHT);
            // 本地模式：ready 导航后等目标页加载完成才揭窗，不闪占位的 error.html（失败页仍直接显示）
            let builder = if matches!(mode, config::Mode::Local(_)) {
                builder.on_page_load({
                    let show_gate = show_gate.clone();
                    let shown = shown.clone();
                    move |window, payload| {
                        let reveal = lock(&show_gate)
                            .page_loaded(matches!(payload.event(), PageLoadEvent::Finished), payload.url().as_str());
                        if reveal && !shown.swap(true, Ordering::SeqCst) {
                            let _ = window.show();
                        }
                    }
                })
            } else {
                builder
            };
            let window = builder.build()?;
            let prefers_dark = window.theme().map(|t| t == tauri::Theme::Dark).unwrap_or(false);
            if prefers_dark {
                window.set_background_color(Some(THEME_BG_DARK))?;
            }

            let sidecar: Arc<Mutex<Option<SidecarHandle>>> = Arc::new(Mutex::new(None));
            app.manage(ManagedState {
                mode: mode.clone(),
                sidecar: sidecar.clone(),
                shown: shown.clone(),
                show_gate,
            });

            match &mode {
                config::Mode::Remote(_) => {
                    window.show()?;
                    shown.store(true, Ordering::SeqCst);
                }
                config::Mode::Local(spec) => {
                    start_sidecar(window, app.handle().clone(), sidecar, spec.clone());
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Syntopica shell")
        .run(|app_handle, event| match event {
            RunEvent::ExitRequested { api, .. } => {
                if !SHUTTING_DOWN.load(Ordering::SeqCst) {
                    api.prevent_exit();
                    match app_handle.get_webview_window(WINDOW_LABEL) {
                        Some(window) => run_shutdown(app_handle, &window),
                        None => app_handle.exit(0),
                    }
                }
            }
            // 兜底：任何旁路退出都不留 sidecar 残留（sidecar 的父进程监视是第二道）
            RunEvent::Exit => {
                let handle = app_handle
                    .try_state::<ManagedState>()
                    .and_then(|s| lock(&s.sidecar).take());
                if let Some(handle) = handle {
                    sidecar::kill_process_group(&mut sidecar::lock_child(&handle.child));
                }
            }
            _ => {}
        });
}

/// Windows：启动前确认 WebView2 运行时存在，缺失时给出可见提示并退出（spec: 缺少 WebView2 Runtime）。
/// 安装包默认走 Evergreen bootstrapper，正常情况下此检查不会触发；它兜住「装完后被卸载/精简系统」的情况。
#[cfg(target_os = "windows")]
fn ensure_webview2() {
    // Evergreen 有两种安装形态：机器级（HKLM WOW6432Node）与每用户（HKCU），任一存在即可。
    const GUID: &str = r"\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    let hklm = format!(r"HKLM\SOFTWARE\WOW6432Node{GUID}");
    let hkcu = format!(r"HKCU\SOFTWARE{GUID}");

    let reg_hit = |key: &str| {
        std::process::Command::new("reg")
            .args(["query", key, "/v", "pv"])
            .output()
            .map(|out| out.status.success())
            .unwrap_or(true) // 查询本身失败时不阻断启动
    };

    if !(reg_hit(&hklm) || reg_hit(&hkcu)) {
        message_box(
            "Syntopica 需要 Microsoft Edge WebView2 运行时。\n\n请安装后重新启动：\nhttps://developer.microsoft.com/microsoft-edge/webview2/",
            "Syntopica · 缺少 WebView2 运行时",
        );
        std::process::exit(2);
    }
}

#[cfg(target_os = "windows")]
fn message_box(text: &str, caption: &str) {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(hwnd: *mut core::ffi::c_void, text: *const u16, caption: *const u16, utype: u32) -> i32;
    }
    const MB_ICONERROR: u32 = 0x0000_0010;

    let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() };
    let (t, c) = (wide(text), wide(caption));
    unsafe {
        MessageBoxW(std::ptr::null_mut(), t.as_ptr(), c.as_ptr(), MB_ICONERROR);
    }
}

#[cfg(not(target_os = "windows"))]
fn ensure_webview2() {}

#[cfg(test)]
mod tests {
    use super::*;

    fn stdout_event(line: &str) -> Signal {
        Signal::Event(sidecar::parse_event(line).unwrap())
    }

    #[test]
    fn startup_renews_with_each_event_until_ready() {
        let start = Instant::now();
        let mut startup = StartupWait::new(start, None);
        let mut state = LoopState::default();
        for (at, line) in [
            (20, r#"{"event":"listening","port":5100}"#),
            (70, r#"{"event":"stage","stage":"pg_initdb"}"#),
            (120, r#"{"event":"stage","stage":"pg_initdb"}"#),
        ] {
            let signal = startup.receive(start + Duration::from_secs(at), stdout_event(line));
            let decision = sidecar::transition(&mut state, signal);
            if line.contains(r#""event":"listening""#) {
                // 拿到端口就导航（前端显示启动屏），后续事件不再改变结论。
                assert_eq!(decision, Decision::Navigate(sidecar::app_url(5100)));
            } else {
                assert_eq!(decision, Decision::None);
            }
        }
        let ready = startup.receive(
            start + Duration::from_secs(170),
            stdout_event(r#"{"event":"ready","port":5100}"#),
        );
        assert_eq!(sidecar::transition(&mut state, ready), Decision::None, "已导航过，ready 不重载页面");
    }

    #[test]
    fn startup_idle_timeout_reports_last_stage_and_event_log_path() {
        let start = Instant::now();
        let mut startup = StartupWait::new(start, Some("env.log".into()));
        startup.receive(
            start,
            stdout_event(r#"{"event":"stage","stage":"pg_initdb","log_path":"sidecar.log"}"#),
        );
        startup.receive(
            start + Duration::from_secs(10),
            stdout_event(r#"{"event":"stage","stage":"pg_start"}"#),
        );
        assert_eq!(startup.deadline(), start + Duration::from_secs(70));
        let late = startup.receive(
            start + Duration::from_secs(70),
            stdout_event(r#"{"event":"ready","port":5100}"#),
        );
        assert_eq!(late, Signal::Timeout);
        assert_eq!(
            startup.timeout_reason(),
            "启动超时：最后阶段或事件：pg_start；sidecar 日志：sidecar.log"
        );
    }

    #[test]
    fn early_exit_reports_last_stage_and_event_log_path() {
        let start = Instant::now();
        let mut state = LoopState::default();
        let mut startup = StartupWait::new(start, None);
        // 还没收到任何事件就退出：只有退出码，不编造阶段与日志路径。
        assert_eq!(
            startup.exit_reason(&state, Some(1)),
            "启动失败（退出码 1）；最后阶段或事件：无（尚未收到事件）"
        );
        let listening = startup.receive(start, stdout_event(r#"{"event":"listening","port":5100}"#));
        sidecar::transition(&mut state, listening);
        let stage = startup.receive(
            start + Duration::from_millis(5),
            stdout_event(r#"{"event":"stage","stage":"pg_database","log_path":"sidecar.log"}"#),
        );
        sidecar::transition(&mut state, stage);
        assert_eq!(
            startup.exit_reason(&state, Some(2)),
            "启动失败（退出码 2）；最后阶段或事件：pg_database；sidecar 日志：sidecar.log"
        );
        assert_eq!(
            startup.exit_reason(&state, None),
            "启动失败（被信号终止）；最后阶段或事件：pg_database；sidecar 日志：sidecar.log"
        );
        // 就绪后退出：只补日志路径，不带恒为 ready 的「最后事件」。
        let ready = startup.receive(start + Duration::from_secs(1), stdout_event(r#"{"event":"ready","port":5100}"#));
        assert_eq!(sidecar::transition(&mut state, ready), Decision::None);
        assert!(state.ready);
        assert_eq!(
            startup.exit_reason(&state, Some(0)),
            "本地服务已退出；sidecar 日志：sidecar.log"
        );
    }

    #[test]
    fn startup_without_stage_uses_event_name_and_environment_log_path() {
        let start = Instant::now();
        let mut startup = StartupWait::new(start, Some("env.log".into()));
        assert_eq!(startup.deadline(), start + Duration::from_secs(60));
        assert_eq!(
            startup.timeout_reason(),
            "启动超时：最后阶段或事件：无（尚未收到事件）；sidecar 日志：env.log"
        );
        startup.receive(start, stdout_event(r#"{"event":"listening","port":5100}"#));
        assert_eq!(
            startup.timeout_reason(),
            "启动超时：最后阶段或事件：listening；sidecar 日志：env.log"
        );
    }

    #[test]
    fn startup_has_an_absolute_cap_despite_continued_events() {
        let start = Instant::now();
        let cap = start + Duration::from_secs(180);
        let mut startup = StartupWait::new(start, None);
        let stage = r#"{"event":"stage","stage":"migrate"}"#;
        for at in [50, 100, 150, 179] {
            let now = start + Duration::from_secs(at);
            assert_eq!(startup.receive(now, stdout_event(stage)), stdout_event(stage));
        }
        assert_eq!(startup.deadline(), cap);
        assert_eq!(startup.receive(cap, stdout_event(stage)), Signal::Timeout);
    }

    #[test]
    fn expired_startup_rejects_queued_events_but_ready_monitor_ignores_deadline() {
        let now = Instant::now();
        let mut startup = StartupWait::new(now, None);
        startup.hard_deadline = now;
        let (tx, rx) = std::sync::mpsc::channel();
        tx.send(Signal::Exited(Some(0))).unwrap();
        let mut state = LoopState::default();
        assert_eq!(next_signal(&rx, &state, &mut startup), Some(Signal::Timeout));
        state.ready = true;
        assert_eq!(next_signal(&rx, &state, &mut startup), Some(Signal::Exited(Some(0))));
    }

    #[test]
    fn error_url_encodes_reason_and_target() {
        let url = local_error_url("http://127.0.0.1:5100/", "启动超时");
        assert_eq!(
            url,
            format!(
                "error.html?target={}&reason={}&source=",
                nav::encode("http://127.0.0.1:5100/"),
                nav::encode("启动超时")
            )
        );
    }

    #[test]
    fn local_target_prefers_loopback_url_over_binary_path() {
        assert_eq!(local_target(Some(5101), "/opt/syntopica-server"), "http://127.0.0.1:5101/");
        assert_eq!(local_target(None, "/opt/syntopica-server"), "/opt/syntopica-server");
    }

    #[test]
    fn app_url_keeps_path_and_query() {
        let page = local_error_url("http://127.0.0.1:5100/", "本地服务已退出");
        let url = app_url(&page);
        assert_eq!(url.path(), "/error.html");
        assert_eq!(url.query(), Some(page.trim_start_matches("error.html?")));
    }

    // —— 句柄同步 / 端口短等（真子进程充当 sidecar，仅 Unix：独立进程组好收尾） ——

    #[cfg(unix)]
    fn slot_with_sleeping_child() -> Arc<Mutex<Option<SidecarHandle>>> {
        use std::os::unix::process::CommandExt;
        use std::process::Command;
        let child = Command::new("sleep").arg("30").process_group(0).spawn().unwrap();
        Arc::new(Mutex::new(Some(SidecarHandle {
            port: None,
            child: Arc::new(Mutex::new(child)),
            _parent_pipe: None,
        })))
    }

    #[cfg(unix)]
    fn reap(slot: &Arc<Mutex<Option<SidecarHandle>>>) {
        if let Some(handle) = lock(slot).take() {
            sidecar::kill_process_group(&mut sidecar::lock_child(&handle.child));
        }
    }

    #[cfg(unix)]
    #[test]
    fn listening_syncs_port_into_handle_before_ready() {
        let slot = slot_with_sleeping_child();
        let mut state = LoopState::default();
        // listening 后、ready 前：先导航到本机页面（前端显示启动屏），同时句柄已同步 →
        // 端口立刻可被关停序列取用。
        assert_eq!(
            advance(&mut state, &slot, Signal::Event(Event::Listening { port: 5105 })),
            Decision::Navigate("http://127.0.0.1:5105/".into())
        );
        assert!(!state.ready);
        assert_eq!(lock(&slot).as_ref().and_then(|h| h.port), Some(5105));
        reap(&slot);
    }

    #[cfg(unix)]
    #[test]
    fn await_port_returns_as_soon_as_port_is_published() {
        let slot = slot_with_sleeping_child();
        let publisher = slot.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(100));
            lock(&publisher).as_mut().unwrap().port = Some(5106);
        });
        let started = Instant::now();
        assert_eq!(await_port(&slot, sidecar::PORT_WAIT_TIMEOUT), Some(5106));
        assert!(started.elapsed() < sidecar::PORT_WAIT_TIMEOUT);
        reap(&slot);
    }

    #[cfg(unix)]
    #[test]
    fn await_port_gives_up_when_port_never_arrives() {
        let slot = slot_with_sleeping_child();
        let started = Instant::now();
        assert_eq!(await_port(&slot, Duration::from_millis(150)), None);
        assert!(started.elapsed() >= Duration::from_millis(150) && started.elapsed() < Duration::from_secs(2));
        reap(&slot);
    }

    #[cfg(unix)]
    #[test]
    fn await_port_stops_once_handle_is_gone() {
        let slot = slot_with_sleeping_child();
        // 短等期间 sidecar 自己退了：事件循环 fail() 摘掉句柄，短等随即结束
        reap(&slot);
        let started = Instant::now();
        assert_eq!(await_port(&slot, sidecar::PORT_WAIT_TIMEOUT), None);
        assert!(started.elapsed() < sidecar::PORT_WAIT_TIMEOUT);
    }

    // —— 揭窗门 ——

    #[test]
    fn show_gate_opens_only_when_awaited_page_finishes() {
        let mut gate = ShowGate::default();
        // 建窗时占位 error.html 自己的加载不算
        assert!(!gate.page_loaded(true, "tauri://localhost/error.html"));
        gate.awaiting("http://127.0.0.1:5100/");
        // 导航刚提交（Started）：占位页还在屏上，不放行
        assert!(!gate.page_loaded(false, "http://127.0.0.1:5100/"));
        // 失败页加载完成也不算
        assert!(!gate.page_loaded(true, "tauri://localhost/error.html?reason=x"));
        assert!(gate.page_loaded(true, "http://127.0.0.1:5100/"));
        // 只放行一次
        assert!(!gate.page_loaded(true, "http://127.0.0.1:5100/"));
        assert_eq!(gate.awaiting, None);
    }

    #[test]
    fn show_gate_matches_by_origin() {
        let mut gate = ShowGate::default();
        gate.awaiting("http://127.0.0.1:5100/");
        // 同 origin 的别的路径（服务端跳转）也算加载完成
        assert!(gate.page_loaded(true, "http://127.0.0.1:5100/index.html"));
        gate.awaiting("http://127.0.0.1:5100/");
        // 端口不同（上一次 sidecar 的残留页）不算；Windows 的占位 origin 同样不算
        assert!(!gate.page_loaded(true, "http://127.0.0.1:5101/"));
        assert!(!gate.page_loaded(true, "http://tauri.localhost/error.html"));
        assert!(!gate.page_loaded(true, "not a url"));
    }

    #[test]
    fn show_gate_cancel_drops_pending_reveal() {
        let mut gate = ShowGate::default();
        gate.awaiting("http://127.0.0.1:5100/");
        gate.cancel();
        assert!(!gate.page_loaded(true, "http://127.0.0.1:5100/"));
    }

    #[test]
    fn reveal_when_loaded_arms_only_while_hidden() {
        let gate = Arc::new(Mutex::new(ShowGate::default()));
        let shown = Arc::new(AtomicBool::new(false));
        // 首次就绪：窗口还隐着 → 挂等待（兜底定时器随测试进程结束）
        reveal_when_loaded(&gate, &shown, "http://127.0.0.1:5100/", || {});
        assert_eq!(lock(&gate).awaiting.as_deref(), Some("http://127.0.0.1:5100/"));
        assert!(!shown.load(Ordering::SeqCst));
        // 失败页「重试」后就绪：窗口已可见 → 不挂等待，保持可见
        lock(&gate).cancel();
        shown.store(true, Ordering::SeqCst);
        reveal_when_loaded(&gate, &shown, "http://127.0.0.1:5101/", || {});
        assert_eq!(lock(&gate).awaiting, None);
    }

    // —— 揭窗兜底 ——

    #[test]
    fn show_gate_fallback_claims_only_the_wait_it_was_armed_for() {
        let mut gate = ShowGate::default();
        // 没挂过等待：没有可接的揭窗权
        assert!(!gate.claim_fallback(0));
        let url = "http://127.0.0.1:5100/";
        let token = gate.awaiting(url);
        assert!(gate.claim_fallback(token));
        // 接过之后等待已撤：迟到的 Finished 不再重复揭窗，兜底也只接一次
        assert_eq!(gate.awaiting, None);
        assert!(!gate.page_loaded(true, url));
        assert!(!gate.claim_fallback(token));
        // Finished 先到：定时器作废
        let token = gate.awaiting(url);
        assert!(gate.page_loaded(true, url));
        assert!(!gate.claim_fallback(token));
        // fail() 取消：定时器作废
        let token = gate.awaiting(url);
        gate.cancel();
        assert!(!gate.claim_fallback(token));
        // 被新一次等待取代：旧定时器作废，只认新的
        let stale = gate.awaiting(url);
        let current = gate.awaiting("http://127.0.0.1:5101/");
        assert!(!gate.claim_fallback(stale));
        assert!(gate.claim_fallback(current));
    }

    /// 已挂等待的门 + 窗口未显示的标记 + 本次令牌。
    fn armed_gate() -> (Arc<Mutex<ShowGate>>, Arc<AtomicBool>, u64) {
        let gate = Arc::new(Mutex::new(ShowGate::default()));
        let shown = Arc::new(AtomicBool::new(false));
        let token = lock(&gate).awaiting("http://127.0.0.1:5100/");
        (gate, shown, token)
    }

    /// 起一个短时限的兜底定时器，返回（句柄，是否揭过窗）；`join` 后断言。
    fn short_fallback(
        gate: &Arc<Mutex<ShowGate>>,
        shown: &Arc<AtomicBool>,
        token: u64,
    ) -> (std::thread::JoinHandle<()>, Arc<AtomicBool>) {
        let fired = Arc::new(AtomicBool::new(false));
        let setter = fired.clone();
        let timer = spawn_reveal_fallback(gate.clone(), shown.clone(), token, Duration::from_millis(100), move || {
            setter.store(true, Ordering::SeqCst);
        });
        (timer, fired)
    }

    #[test]
    fn reveal_fallback_fires_when_finished_never_arrives() {
        let (gate, shown, token) = armed_gate();
        let (timer, fired) = short_fallback(&gate, &shown, token);
        timer.join().unwrap();
        assert!(fired.load(Ordering::SeqCst));
        assert!(shown.load(Ordering::SeqCst));
        assert_eq!(lock(&gate).awaiting, None);
    }

    #[test]
    fn reveal_fallback_stays_silent_when_finished_wins() {
        let (gate, shown, token) = armed_gate();
        let (timer, fired) = short_fallback(&gate, &shown, token);
        // Finished 先到（UI 线程正常揭窗）：定时器到期后不得再 show
        assert!(lock(&gate).page_loaded(true, "http://127.0.0.1:5100/"));
        shown.store(true, Ordering::SeqCst);
        timer.join().unwrap();
        assert!(!fired.load(Ordering::SeqCst));
    }

    #[test]
    fn reveal_fallback_stays_silent_after_cancel() {
        let (gate, shown, token) = armed_gate();
        let (timer, fired) = short_fallback(&gate, &shown, token);
        // fail() 撤销等待，失败页随后自己 show
        lock(&gate).cancel();
        timer.join().unwrap();
        assert!(!fired.load(Ordering::SeqCst));
    }

    #[test]
    fn shutdown_cancels_pending_reveal_so_finished_and_fallback_stay_silent() {
        // ready 后页面加载中收到退出请求：run_shutdown 第一件事就是撤掉揭窗等待
        let (gate, shown, token) = armed_gate();
        let (timer, fired) = short_fallback(&gate, &shown, token);
        cancel_reveal(&gate);
        // 迟到的 Finished（sidecar 排空在途请求后页面加载完成）不再揭窗
        assert!(!lock(&gate).page_loaded(true, "http://127.0.0.1:5100/"));
        // 兜底定时器同样作废：到点不 show
        timer.join().unwrap();
        assert!(!fired.load(Ordering::SeqCst));
        assert!(!shown.load(Ordering::SeqCst));
    }

    #[test]
    fn reveal_fallback_stays_silent_once_window_is_shown() {
        let (gate, shown, token) = armed_gate();
        let (timer, fired) = short_fallback(&gate, &shown, token);
        // 等待没撤但窗口已显示（失败页抢先一步）：不重复 show
        shown.store(true, Ordering::SeqCst);
        timer.join().unwrap();
        assert!(!fired.load(Ordering::SeqCst));
    }
}
