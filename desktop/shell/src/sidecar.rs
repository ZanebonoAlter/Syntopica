//! sidecar（本地后端）进程管理、stdout 生命周期事件解析与关停。
//!
//! 壳以独立进程组 spawn Go 服务端，逐行解析其 stdout 事件（`listening` / `ready`），
//! 非事件行转发壳 stderr；关停用标准库 `TcpStream` 手写环回 HTTP/1.1 POST。
//! 本模块不依赖 tauri：事件循环的状态迁移（`transition`）与关停计划（`shutdown_plan`）可纯单测。

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

pub const LISTEN_ADDR_ENV: &str = "SERVER_LISTEN_ADDR";
pub const PARENT_PID_ENV: &str = "SYNTOPICA_PARENT_PID";
pub const LISTEN_ADDR: &str = "127.0.0.1:0";
pub const SHUTDOWN_PATH: &str = "/admin/shutdown";
pub const SHUTDOWN_BODY: &str = r#"{"reason":"window-close"}"#;
pub const STARTUP_TIMEOUT_REASON: &str = "启动超时";
pub const LOCAL_EXITED_REASON: &str = "本地服务已退出";

/// 进程退出轮询间隔。
const EXIT_POLL_INTERVAL: Duration = Duration::from_millis(50);
/// 强杀后给进程收尸的宽限（SIGKILL 后通常毫秒级退出）。
const KILL_REAP_GRACE: Duration = Duration::from_secs(1);

/// stdout 生命周期事件。`Other` 不触发导航，仍提供启动进度与诊断信息。
#[derive(Debug, PartialEq, Eq)]
pub enum Event {
    Listening { port: u16 },
    Ready { port: u16 },
    Other { label: String, log_path: Option<String> },
}

/// 事件循环的输入：一行事件、进程退出，或就绪等待到期。
#[derive(Debug, PartialEq, Eq)]
pub enum Signal {
    Event(Event),
    Exited(Option<i32>),
    Timeout,
}

#[derive(Debug)]
pub enum LaunchError {
    NotFound(PathBuf),
    IncompleteBundle(Vec<String>),
    Spawn(std::io::Error),
}

impl LaunchError {
    pub fn reason(&self) -> String {
        match self {
            LaunchError::NotFound(path) => {
                format!("启动失败（未找到 sidecar 二进制：{}）", path.display())
            }
            LaunchError::IncompleteBundle(missing) => format!(
                "包不完整，缺少：{}。请完整解压后再试。",
                missing.join("、")
            ),
            LaunchError::Spawn(e) => format!("启动失败（无法启动：{e}）"),
        }
    }
}

/// 解析一行 stdout。只认可「能解析为 JSON 且带 `event` 字段」的行；
/// 其余（配置打印、空行、截断 JSON）返回 `None`，由调用方转发 stderr。
pub fn parse_event(line: &str) -> Option<Event> {
    let value: serde_json::Value = serde_json::from_str(line.trim()).ok()?;
    let event = value.get("event")?.as_str()?;
    match event {
        "listening" => Some(Event::Listening { port: port_of(&value)? }),
        "ready" => Some(Event::Ready { port: port_of(&value)? }),
        _ => Some(Event::Other {
            label: value
                .get("stage")
                .and_then(serde_json::Value::as_str)
                .filter(|stage| !stage.is_empty())
                .unwrap_or(event)
                .to_owned(),
            log_path: value
                .get("log_path")
                .and_then(serde_json::Value::as_str)
                .filter(|path| !path.is_empty())
                .map(str::to_owned),
        }),
    }
}

fn port_of(value: &serde_json::Value) -> Option<u16> {
    value.get("port").and_then(serde_json::Value::as_u64).map(|p| p as u16)
}

/// 就绪后窗口导航的应用地址。
pub fn app_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}/")
}

/// 事件循环状态：`listening` 记端口，`ready` 置位，超时打标。
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct LoopState {
    pub port: Option<u16>,
    pub ready: bool,
    pub timed_out: bool,
    /// 是否已经导航过（listening / ready 只导航一次，避免重载已显示的启动屏）。
    pub navigated: bool,
}

/// 单步迁移后壳要执行的动作。
#[derive(Debug, PartialEq, Eq)]
pub enum Decision {
    None,
    /// 就绪：导航到给定地址并显示窗口。
    Navigate(String),
    /// 就绪等待到期：强杀进程组，随后仍等 `Exited`（或宽限到期）再报「启动超时」。
    Kill,
    /// 终态：显示失败页，文案见 `exit_reason`。
    Fail(String),
}

pub fn transition(state: &mut LoopState, signal: Signal) -> Decision {
    match signal {
        Signal::Event(Event::Listening { port }) => {
            state.port = Some(port);
            // 一拿到端口就导航：首启时边车还要 initdb（几十秒），页面与静态资源在未就绪期
            // 是放行的，前端会显示「正在准备本地数据库」启动屏；等 ready 再导航会让窗口
            // 空白几十秒。ready 仍用于超时判定与状态收敛。
            navigate_once(state, port)
        }
        Signal::Event(Event::Ready { port }) => {
            state.port = Some(port);
            state.ready = true;
            // 正常情况 listening 已导航过；只有直接收到 ready（没有 listening）时才补一次。
            navigate_once(state, port)
        }
        Signal::Event(Event::Other { .. }) => Decision::None,
        Signal::Timeout => {
            if state.ready || state.timed_out {
                Decision::None
            } else {
                state.timed_out = true;
                Decision::Kill
            }
        }
        Signal::Exited(code) => Decision::Fail(exit_reason(state, code)),
    }
}

/// 失败页文案：三种终态（启动失败 + 退出码 / 启动超时 / 就绪后退出）。
pub fn exit_reason(state: &LoopState, code: Option<i32>) -> String {
    if state.timed_out {
        return STARTUP_TIMEOUT_REASON.to_string();
    }
    if state.ready {
        return LOCAL_EXITED_REASON.to_string();
    }
    match code {
        Some(code) => format!("启动失败（退出码 {code}）"),
        None => "启动失败（被信号终止）".to_string(),
    }
}

/// 发布包 `app\` 下必须存在的文件；缺任何一项都在 spawn 前报失败页。
pub fn missing_bundle_files(app: &Path) -> Vec<String> {
    let executable = |name: &str| {
        if cfg!(windows) { format!("{name}.exe") } else { name.to_string() }
    };
    let required = [
        crate::config::sidecar_file_name(),
        "configs/config.yaml".to_string(),
        "frontend/index.html".to_string(),
        format!("pgsql/bin/{}", executable("postgres")),
        format!("pgsql/bin/{}", executable("initdb")),
        format!("pgsql/bin/{}", executable("pg_ctl")),
        "pgsql/share/extension/vector.control".to_string(),
    ];
    required
        .into_iter()
        .filter(|relative| !app.join(relative).is_file())
        .collect()
}

/// 运行中的 sidecar：`Child` 由退出监视线程与关停序列共享；`parent_pipe` 必须一直活到壳退出。
pub struct Sidecar {
    pub child: Arc<Mutex<Child>>,
    pub events: Receiver<Signal>,
    /// 壳握住的 stdin 写端。丢弃/关闭后边车读到 EOF，自行优雅关停并停库。
    pub parent_pipe: Option<ChildStdin>,
}

fn local_command(bin: &Path, cwd: &Path) -> Command {
    let mut command = Command::new(bin);
    command
        .current_dir(cwd)
        .env(LISTEN_ADDR_ENV, LISTEN_ADDR)
        .env(PARENT_PID_ENV, std::process::id().to_string())
        .env("DATABASE_MODE", "embedded")
        .env_remove("DATABASE_DSN")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    // 边车是控制台子系统程序：不显式掐掉控制台，Windows 会为它弹一个黑窗口（用户
    // 关掉那个窗口等于给进程发 CTRL_CLOSE_EVENT，数据库跟着硬死）。
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// 启动边车前检查发布包完整性，再启动两条后台线程解析 stdout / 轮询退出。
/// `bundle_app = None` 表示开发态本地模式，不按发布包布局检查。
pub fn spawn_local(
    bin: &Path,
    cwd: &Path,
    bundle_app: Option<&Path>,
) -> Result<Sidecar, LaunchError> {
    if let Some(app) = bundle_app {
        let missing = missing_bundle_files(app);
        if !missing.is_empty() {
            return Err(LaunchError::IncompleteBundle(missing));
        }
    }
    if !bin.is_file() {
        return Err(LaunchError::NotFound(bin.to_path_buf()));
    }
    let mut child = local_command(bin, cwd).spawn().map_err(LaunchError::Spawn)?;
    let Some(stdout) = child.stdout.take() else {
        // 拿不到管道就无法发现就绪：立刻收掉，不留孤儿
        let _ = child.kill();
        let _ = child.wait();
        return Err(LaunchError::Spawn(std::io::Error::other("stdout 管道不可用")));
    };
    let parent_pipe = child.stdin.take();
    if parent_pipe.is_none() {
        let _ = child.kill();
        let _ = child.wait();
        return Err(LaunchError::Spawn(std::io::Error::other("stdin 管道不可用")));
    }
    let child = Arc::new(Mutex::new(child));
    let (tx, rx) = mpsc::channel::<Signal>();
    let tx_reader = tx.clone();
    let waiter = child.clone();
    std::thread::spawn(move || read_stdout(stdout, tx_reader));
    std::thread::spawn(move || watch_exit(waiter, tx));
    Ok(Sidecar { child, events: rx, parent_pipe })
}

fn read_stdout(stdout: std::process::ChildStdout, tx: Sender<Signal>) {
    for line in BufReader::new(stdout).lines() {
        let line = match line {
            Ok(l) => l,
            Err(e) => {
                eprintln!("[sidecar] stdout 读取中断：{e}");
                break;
            }
        };
        match parse_event(&line) {
            Some(event) => {
                if tx.send(Signal::Event(event)).is_err() {
                    break;
                }
            }
            None => eprintln!("[sidecar] {line}"),
        }
    }
}

/// 轮询 `try_wait`（每次短暂持锁，关停序列才插得进来 wait / kill）；退出码经 `events` 回报。
/// std 会缓存 `try_wait` 拿到的退出状态，关停序列先收尸后这里仍能拿到同一状态。
fn watch_exit(child: Arc<Mutex<Child>>, tx: Sender<Signal>) {
    loop {
        let status = {
            let mut child = lock_child(&child);
            child.try_wait()
        };
        let status = match status {
            Ok(Some(status)) => status,
            Ok(None) => {
                std::thread::sleep(EXIT_POLL_INTERVAL);
                continue;
            }
            Err(e) => {
                eprintln!("[sidecar] 等待进程退出失败：{e}");
                let _ = tx.send(Signal::Exited(None));
                return;
            }
        };
        let _ = tx.send(Signal::Exited(status.code()));
        return;
    }
}

/// 锁 `Child`；锁中毒也继续（进程操作不该因别的线程 panic 而停摆）。
pub fn lock_child(child: &Arc<Mutex<Child>>) -> MutexGuard<'_, Child> {
    child.lock().unwrap_or_else(PoisonError::into_inner)
}

/// 等待子进程退出；超时返回 `false`。
pub fn wait_timeout(child: &mut Child, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return true,
            Ok(None) => {
                if Instant::now() >= deadline {
                    return false;
                }
                std::thread::sleep(EXIT_POLL_INTERVAL);
            }
            Err(_) => return false,
        }
    }
}

/// 强杀整个进程组（Unix：`kill(-pgid, SIGKILL)`；Windows：`child.kill()`）。
/// 已退出（含被关停序列收尸）则不动：pid 回收后 `-pgid` 可能指向无关进程组。
#[cfg(unix)]
pub fn kill_process_group(child: &mut Child) {
    if matches!(child.try_wait(), Ok(Some(_))) {
        return;
    }
    let pgid = child.id() as i32;
    // SAFETY: pgid 取自已 spawn 的子进程，spawn 时 process_group(0) 使子进程自成进程组。
    unsafe {
        libc::kill(-pgid, libc::SIGKILL);
    }
    let _ = wait_timeout(child, KILL_REAP_GRACE);
}

#[cfg(windows)]
pub fn kill_process_group(child: &mut Child) {
    if matches!(child.try_wait(), Ok(Some(_))) {
        return;
    }
    let _ = child.kill();
    let _ = wait_timeout(child, KILL_REAP_GRACE);
}

/// 读响应体的上限：异常服务端（如兜底页把整页塞回来）不能把壳撑爆。
pub const MAX_REPLY_BODY: usize = 64 * 1024;
/// 日志里引用响应体的字节上限（任务要求「前 200 字节」）。
pub const REPLY_SNIPPET_BYTES: usize = 200;

/// 构造一次环回 HTTP/1.1 POST 请求字节（不引入 HTTP 客户端依赖）。
pub fn build_http_post(addr: &str, path: &str, body: &str) -> Vec<u8> {
    format!(
        "POST {path} HTTP/1.1\r\nHost: {addr}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
    .into_bytes()
}

/// 一次环回 HTTP 响应：状态码 + content-type + 响应体文本（超 `MAX_REPLY_BODY` 部分丢弃）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpReply {
    pub status: u16,
    pub content_type: Option<String>,
    pub body: String,
}

/// 关停请求的受理结果。**HTTP 200 ≠ 关停被接受**：服务端有全局 SPA 兜底中间件
/// （`frontend/` 存在时未放行路径一律回 `200 + index.html`），所以只认响应体 `accepted:true`。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ShutdownReply {
    /// 响应体 `{"accepted":true}`。
    Accepted,
    /// 服务端有应答但没受理：非 2xx，或 2xx 的响应体不是 `accepted:true`（如兜底页）。
    Rejected { status: u16, detail: String },
    /// 没拿到可判读的应答：连接 / 写入 / 读取失败（含超时）。
    Malformed { reason: String },
}

impl ShutdownReply {
    /// 关停序列打的那一行（不含 `[shell]` 前缀）。未被受理时说明后续仍按原计划等待。
    pub fn note(&self) -> String {
        match self {
            Self::Accepted => "sidecar 已接受关停请求".to_string(),
            Self::Rejected { status, detail } => {
                format!("关停请求未被接受（status={status}, {detail}），继续等进程退出，超时强杀")
            }
            Self::Malformed { reason } => {
                format!("关停请求未被接受（{reason}），继续等进程退出，超时强杀")
            }
        }
    }
}

/// 发送环回 HTTP/1.1 POST，把状态行、响应头与响应体都读回来（`Connection: close` 下读到 EOF）。
pub fn post_json(addr: &str, path: &str, body: &str, timeout: Duration) -> Result<HttpReply, String> {
    let mut stream = TcpStream::connect_timeout(
        &addr.parse().map_err(|e| format!("地址无效：{e}"))?,
        timeout,
    )
    .map_err(|e| format!("连接失败：{e}"))?;
    stream
        .set_read_timeout(Some(timeout))
        .map_err(|e| format!("设置读超时失败：{e}"))?;
    stream
        .set_write_timeout(Some(timeout))
        .map_err(|e| format!("设置写超时失败：{e}"))?;
    stream
        .write_all(&build_http_post(addr, path, body))
        .map_err(|e| format!("写入失败：{e}"))?;

    read_http_reply(BufReader::new(stream))
}

/// 解析一次 HTTP 响应：状态行 → 头（取 content-type / content-length）→ 体。
fn read_http_reply(mut reader: BufReader<TcpStream>) -> Result<HttpReply, String> {
    let mut status_line = String::new();
    reader
        .read_line(&mut status_line)
        .map_err(|e| format!("读取状态行{}：{e}", timeout_note(&e)))?;
    let status = crate::nav::parse_status_line(status_line.trim())
        .ok_or_else(|| "响应不是 HTTP".to_string())?;
    let (content_type, content_length) = read_headers(&mut reader)?;
    let body = read_body(&mut reader, content_length)?;
    Ok(HttpReply { status, content_type, body })
}

/// 读到空行（头结束）为止；EOF 提前断开也按结束处理（体当空）。只取 content-type / content-length。
fn read_headers(reader: &mut BufReader<TcpStream>) -> Result<(Option<String>, Option<usize>), String> {
    let mut content_type = None;
    let mut content_length = None;
    loop {
        let mut line = String::new();
        let n = reader
            .read_line(&mut line)
            .map_err(|e| format!("读取响应头{}：{e}", timeout_note(&e)))?;
        if n == 0 {
            break;
        }
        let line = line.trim_end();
        if line.is_empty() {
            break;
        }
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        if name.trim().eq_ignore_ascii_case("content-type") {
            content_type = Some(value.to_string());
        } else if name.trim().eq_ignore_ascii_case("content-length") {
            content_length = value.parse::<usize>().ok();
        }
    }
    Ok((content_type, content_length))
}

/// 读体到 EOF / `Content-Length` 满足 / `MAX_REPLY_BODY` 上限为止；读失败或超时返回 Err（带原因）。
fn read_body(reader: &mut BufReader<TcpStream>, content_length: Option<usize>) -> Result<String, String> {
    let mut body = Vec::new();
    let mut buf = [0u8; 4096];
    loop {
        if body.len() >= MAX_REPLY_BODY {
            break;
        }
        if content_length.is_some_and(|len| body.len() >= len) {
            break;
        }
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                let room = MAX_REPLY_BODY - body.len();
                body.extend_from_slice(&buf[..n.min(room)]);
            }
            Err(e) => {
                return Err(format!("读取响应体{}：{e}", timeout_note(&e)));
            }
        }
    }
    Ok(String::from_utf8_lossy(&body).to_string())
}

fn timeout_note(e: &std::io::Error) -> &'static str {
    match e.kind() {
        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut => "超时",
        _ => "失败",
    }
}

/// 响应体片段（前 `REPLY_SNIPPET_BYTES` 字节，空白折叠成单空格），让日志一行读完。
fn body_snippet(body: &str) -> String {
    let flat = body.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.is_empty() {
        return "（空）".to_string();
    }
    if flat.len() <= REPLY_SNIPPET_BYTES {
        return flat;
    }
    let mut cut = REPLY_SNIPPET_BYTES;
    while cut > 0 && !flat.is_char_boundary(cut) {
        cut -= 1;
    }
    format!("{}…", &flat[..cut])
}

/// 判定关停是否**真的**被受理：2xx 且响应体 `accepted:true` 才算，其余都带上原因。
pub fn classify_shutdown_reply(reply: &HttpReply) -> ShutdownReply {
    let status = reply.status;
    let snippet = body_snippet(&reply.body);
    if !(200..300).contains(&status) {
        return ShutdownReply::Rejected { status, detail: format!("body={snippet}") };
    }
    match serde_json::from_str::<serde_json::Value>(&reply.body) {
        Ok(value) if value.get("accepted").and_then(serde_json::Value::as_bool) == Some(true) => {
            ShutdownReply::Accepted
        }
        Ok(_) => ShutdownReply::Rejected {
            status,
            detail: format!("响应体未声明 accepted:true：{snippet}"),
        },
        Err(_) => {
            let content_type = reply.content_type.as_deref().unwrap_or("未提供");
            ShutdownReply::Rejected {
                status,
                detail: format!("响应体不是 JSON（content-type={content_type}）：{snippet}"),
            }
        }
    }
}

/// 向 sidecar 发关停请求并判定是否受理：POST `/admin/shutdown`，只认响应体 `accepted:true`。
pub fn post_shutdown(port: u16, timeout: Duration) -> ShutdownReply {
    match post_json(&format!("127.0.0.1:{port}"), SHUTDOWN_PATH, SHUTDOWN_BODY, timeout) {
        Ok(reply) => classify_shutdown_reply(&reply),
        Err(reason) => ShutdownReply::Malformed { reason },
    }
}

/// 关停序列里端口未知时（spawn 后尚未 listening）等事件循环把端口同步进句柄的上限（spawn → listening 实测 ≤1s）。
pub const PORT_WAIT_TIMEOUT: Duration = Duration::from_secs(2);
/// 端口一直没等到时等 sidecar 自然退出的上限：此时无在途作业，不必陪它等满优雅关停的上限。
pub const EARLY_EXIT_WAIT_TIMEOUT: Duration = Duration::from_secs(5);

/// 关停序列计划：sidecar 不在跑直接收尾；有端口（含 listening 后、ready 前）发关停请求再等退出（超时强杀）；
/// 已 spawn 但端口未知则先短等端口（`AwaitPort`），按结果解成 `Wait`。
#[derive(Debug, PartialEq, Eq)]
pub enum ShutdownPlan {
    Nothing,
    /// 等它退出（超时强杀）；有端口先发关停请求，没端口只短等（见 `exit_wait_timeout`）。
    Wait { post_to: Option<u16> },
    /// 已 spawn 但尚未 listening：短等 `PORT_WAIT_TIMEOUT` 让事件循环把端口同步进句柄，再按结果解成 `Wait`。
    AwaitPort,
}

pub fn shutdown_plan(running: bool, port: Option<u16>) -> ShutdownPlan {
    match (running, port) {
        (false, _) => ShutdownPlan::Nothing,
        (true, Some(port)) => ShutdownPlan::Wait { post_to: Some(port) },
        (true, None) => ShutdownPlan::AwaitPort,
    }
}

/// `Wait` 里「等 sidecar 退出」的上限：发过关停请求等满 `graceful`；没端口可发（无在途作业）只短等。
pub fn exit_wait_timeout(post_to: Option<u16>, graceful: Duration) -> Duration {
    if post_to.is_some() {
        graceful
    } else {
        EARLY_EXIT_WAIT_TIMEOUT
    }
}

/// 关停请求之后的收尾：无论受理与否都按原计划等进程退出（超时强杀）——未被受理只多一行日志，
/// 不缩短等待、也不跳过强杀。`note` 是壳打的那一行（不含 `[shell]` 前缀）。
#[derive(Debug, PartialEq, Eq)]
pub struct ShutdownFollowup {
    pub note: String,
    pub wait: Duration,
}

/// 同一端口只导航一次，避免 ready 把已加载的启动屏重新加载。
fn navigate_once(state: &mut LoopState, port: u16) -> Decision {
    if state.navigated {
        return Decision::None;
    }
    state.navigated = true;
    Decision::Navigate(app_url(port))
}

pub fn shutdown_followup(
    reply: &ShutdownReply,
    post_to: Option<u16>,
    graceful: Duration,
) -> ShutdownFollowup {
    ShutdownFollowup { note: reply.note(), wait: exit_wait_timeout(post_to, graceful) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bundle_fixture(tag: &str) -> PathBuf {
        let app = std::env::temp_dir().join(format!(
            "syntopica-shell-bundle-{tag}-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&app).unwrap();
        app
    }

    fn write_bundle_files(app: &Path, skip: Option<&str>) {
        let executable = |name: &str| {
            if cfg!(windows) { format!("{name}.exe") } else { name.to_string() }
        };
        let required = [
            crate::config::sidecar_file_name(),
            "configs/config.yaml".to_string(),
            "frontend/index.html".to_string(),
            format!("pgsql/bin/{}", executable("postgres")),
            format!("pgsql/bin/{}", executable("initdb")),
            format!("pgsql/bin/{}", executable("pg_ctl")),
            "pgsql/share/extension/vector.control".to_string(),
        ];
        for relative in required {
            if skip == Some(relative.as_str()) {
                continue;
            }
            let path = app.join(relative);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, b"").unwrap();
        }
    }

    #[test]
    fn complete_bundle_has_no_missing_files() {
        let app = bundle_fixture("complete");
        write_bundle_files(&app, None);
        assert!(missing_bundle_files(&app).is_empty());
        let _ = std::fs::remove_dir_all(&app);
    }

    #[test]
    fn bundle_missing_one_file_lists_only_that_file() {
        let app = bundle_fixture("one-missing");
        write_bundle_files(&app, Some("frontend/index.html"));
        assert_eq!(missing_bundle_files(&app), vec!["frontend/index.html".to_string()]);
        let _ = std::fs::remove_dir_all(&app);
    }

    #[test]
    fn incomplete_bundle_is_rejected_before_spawn() {
        let app = bundle_fixture("rejected-before-spawn");
        write_bundle_files(&app, Some("pgsql/share/extension/vector.control"));
        let bin = app.join(crate::config::sidecar_file_name());
        match spawn_local(&bin, &app, Some(&app)) {
            Err(LaunchError::IncompleteBundle(missing)) => {
                assert_eq!(missing, vec!["pgsql/share/extension/vector.control".to_string()]);
            }
            Err(other) => panic!("expected IncompleteBundle, got {}", other.reason()),
            Ok(_) => panic!("包不完整时不得 spawn"),
        }
        let _ = std::fs::remove_dir_all(&app);
    }

    #[test]
    fn incomplete_bundle_error_names_every_missing_file() {
        let app = bundle_fixture("error");
        let error = LaunchError::IncompleteBundle(vec![
            "configs/config.yaml".into(),
            "pgsql/bin/postgres.exe".into(),
        ]);
        assert_eq!(
            error.reason(),
            "包不完整，缺少：configs/config.yaml、pgsql/bin/postgres.exe。请完整解压后再试。"
        );
        let _ = std::fs::remove_dir_all(&app);
    }

    #[cfg(unix)]
    #[test]
    fn closing_parent_stdin_lets_sidecar_exit() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!(
            "syntopica-shell-stdin-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("fake-sidecar");
        std::fs::write(&script, "#!/bin/sh\ncat >/dev/null\nexit 7\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut sidecar = spawn_local(&script, &dir, None).unwrap();
        assert!(sidecar.parent_pipe.is_some());
        drop(sidecar.parent_pipe.take());
        assert_eq!(
            sidecar.events.recv_timeout(Duration::from_secs(5)).unwrap(),
            Signal::Exited(Some(7))
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn local_sidecar_overrides_inherited_database_settings() {
        use std::ffi::OsStr;
        let command = local_command(Path::new("syntopica-server"), Path::new("."));
        let env: std::collections::HashMap<_, _> = command.get_envs().collect();
        assert_eq!(env.get(OsStr::new("DATABASE_MODE")), Some(&Some(OsStr::new("embedded"))));
        assert_eq!(env.get(OsStr::new("DATABASE_DSN")), Some(&None));
    }

    // —— stdout 行分类 ——

    #[test]
    fn parse_ready_and_listening() {
        assert_eq!(
            parse_event(r#"{"event":"listening","port":5100}"#),
            Some(Event::Listening { port: 5100 })
        );
        assert_eq!(
            parse_event(r#"{"event":"ready","port":5100,"stages":{"migrate":12}}"#),
            Some(Event::Ready { port: 5100 })
        );
    }

    #[test]
    fn parse_stage_and_fallback_event_name() {
        assert_eq!(
            parse_event(r#"{"event":"stage","stage":"pg_initdb","log_path":"logs/sidecar.log"}"#),
            Some(Event::Other { label: "pg_initdb".into(), log_path: Some("logs/sidecar.log".into()) })
        );
        assert_eq!(
            parse_event(r#"{"event":"shutdown","reason":"signal"}"#),
            Some(Event::Other { label: "shutdown".into(), log_path: None })
        );
    }

    #[test]
    fn non_event_lines_are_none() {
        assert_eq!(parse_event("Config file not found, using defaults"), None);
        assert_eq!(parse_event(""), None);
        assert_eq!(parse_event("   "), None);
        assert_eq!(parse_event(r#"{"event":"rea"#), None);
        assert_eq!(parse_event(r#"{"port":5100}"#), None);
    }

    #[test]
    fn listening_without_port_is_none() {
        assert_eq!(parse_event(r#"{"event":"listening"}"#), None);
    }

    // —— 事件循环状态迁移 ——

    #[test]
    fn listening_then_ready_navigates_to_loopback_url() {
        let mut st = LoopState::default();
        assert_eq!(
            transition(&mut st, Signal::Event(Event::Listening { port: 5101 })),
            Decision::Navigate("http://127.0.0.1:5101/".into()),
            "拿到端口就导航，让前端显示启动屏"
        );
        assert_eq!(st.port, Some(5101));
        assert!(!st.ready);
        assert_eq!(
            transition(&mut st, Signal::Event(Event::Ready { port: 5101 })),
            Decision::None,
            "已经导航过，ready 不重载页面"
        );
        assert!(st.ready);
        // 就绪后不再有启动超时
        assert_eq!(transition(&mut st, Signal::Timeout), Decision::None);
    }

    #[test]
    fn ready_without_prior_listening_still_navigates() {
        let mut st = LoopState::default();
        assert_eq!(
            transition(&mut st, Signal::Event(Event::Ready { port: 5102 })),
            Decision::Navigate("http://127.0.0.1:5102/".into())
        );
        assert_eq!(st.port, Some(5102));
    }

    #[test]
    fn exit_before_ready_reports_exit_code() {
        let mut st = LoopState::default();
        assert_eq!(
            transition(&mut st, Signal::Exited(Some(3))),
            Decision::Fail("启动失败（退出码 3）".into())
        );
        assert_eq!(
            transition(&mut LoopState::default(), Signal::Exited(None)),
            Decision::Fail("启动失败（被信号终止）".into())
        );
    }

    #[test]
    fn exit_after_ready_reports_local_exit() {
        let mut st = LoopState::default();
        transition(&mut st, Signal::Event(Event::Ready { port: 5103 }));
        assert_eq!(
            transition(&mut st, Signal::Exited(Some(0))),
            Decision::Fail("本地服务已退出".into())
        );
        // 非零退出码在就绪后同样归为「已退出」
        assert_eq!(
            transition(&mut st, Signal::Exited(Some(2))),
            Decision::Fail("本地服务已退出".into())
        );
    }

    #[test]
    fn timeout_before_ready_kills_and_reports_timeout() {
        let mut st = LoopState::default();
        transition(&mut st, Signal::Event(Event::Listening { port: 5104 }));
        assert_eq!(transition(&mut st, Signal::Timeout), Decision::Kill);
        assert!(st.timed_out);
        // 强杀后的退出码（信号终止 → None）不改变文案
        assert_eq!(transition(&mut st, Signal::Exited(None)), Decision::Fail("启动超时".into()));
        assert_eq!(transition(&mut st, Signal::Exited(Some(137))), Decision::Fail("启动超时".into()));
    }

    #[test]
    fn other_event_is_a_no_op() {
        assert_eq!(
            transition(
                &mut LoopState::default(),
                Signal::Event(Event::Other { label: "stage".into(), log_path: None }),
            ),
            Decision::None
        );
    }

    // —— 关停计划 ——

    #[test]
    fn shutdown_plan_skips_everything_when_not_running() {
        assert_eq!(shutdown_plan(false, Some(5100)), ShutdownPlan::Nothing);
        assert_eq!(shutdown_plan(false, None), ShutdownPlan::Nothing);
    }

    #[test]
    fn shutdown_plan_posts_whenever_port_is_known() {
        // listening 后、ready 前关窗：端口已被事件循环同步进句柄，照常发关停请求
        assert_eq!(
            shutdown_plan(true, Some(5100)),
            ShutdownPlan::Wait { post_to: Some(5100) }
        );
        let full = Duration::from_secs(20);
        assert_eq!(exit_wait_timeout(Some(5100), full), full);
    }

    #[test]
    fn shutdown_plan_awaits_port_before_listening() {
        // spawn 后尚未 listening 就关窗：没有端口可发请求，先短等端口补上，等不到也只短等自然退出（不等满优雅关停上限）
        assert_eq!(shutdown_plan(true, None), ShutdownPlan::AwaitPort);
        assert!(PORT_WAIT_TIMEOUT <= Duration::from_secs(2));
        let full = Duration::from_secs(20);
        assert_eq!(exit_wait_timeout(None, full), EARLY_EXIT_WAIT_TIMEOUT);
        assert!(EARLY_EXIT_WAIT_TIMEOUT <= Duration::from_secs(5));
    }

    // —— 环回 HTTP POST ——

    #[test]
    fn http_post_bytes_are_well_formed() {
        let body = SHUTDOWN_BODY;
        let text = String::from_utf8(build_http_post("127.0.0.1:5100", SHUTDOWN_PATH, body)).unwrap();
        assert!(text.starts_with("POST /admin/shutdown HTTP/1.1\r\n"));
        assert!(text.contains("Host: 127.0.0.1:5100\r\n"));
        assert!(text.contains("Content-Type: application/json\r\n"));
        assert!(text.contains(&format!("Content-Length: {}\r\n", body.len())));
        assert!(text.contains("Connection: close\r\n"));
        assert!(text.ends_with(body));
    }

    /// 只应答一次请求的假服务端：返回（监听端口，服务线程：回传收到的请求文本）。
    fn fake_server(response: Vec<u8>) -> (u16, std::thread::JoinHandle<String>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 1024];
            let n = stream.read(&mut buf).unwrap();
            let request = String::from_utf8_lossy(&buf[..n]).to_string();
            // 客户端可能先撤（读体上限 / 超时用例）：写失败不影响断言
            let _ = stream.write_all(&response);
            request
        });
        (port, server)
    }

    fn http_response(status_line: &str, content_type: &str, body: &str) -> Vec<u8> {
        format!(
            "{status_line}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
        .into_bytes()
    }

    #[test]
    fn post_json_reads_status_headers_and_body_from_fake_server() {
        let (port, server) = fake_server(http_response(
            "HTTP/1.1 200 OK",
            "application/json; charset=utf-8",
            r#"{"accepted":true}"#,
        ));

        let reply = post_json(&format!("127.0.0.1:{port}"), SHUTDOWN_PATH, SHUTDOWN_BODY, Duration::from_secs(2))
            .unwrap();
        assert_eq!(reply.status, 200);
        assert_eq!(reply.content_type.as_deref(), Some("application/json; charset=utf-8"));
        assert_eq!(reply.body, r#"{"accepted":true}"#);

        let request = server.join().unwrap();
        assert!(request.starts_with("POST /admin/shutdown HTTP/1.1\r\n"));
        assert!(request.contains(&format!("Content-Length: {}", SHUTDOWN_BODY.len())));
        assert!(request.ends_with(SHUTDOWN_BODY));
    }

    // —— 关停请求受理判定（200 ≠ accepted） ——

    #[test]
    fn post_shutdown_accepts_json_accepted_true() {
        let (port, server) = fake_server(http_response(
            "HTTP/1.1 200 OK",
            "application/json; charset=utf-8",
            r#"{"accepted":true}"#,
        ));
        let reply = post_shutdown(port, Duration::from_secs(2));
        assert_eq!(reply, ShutdownReply::Accepted);
        assert_eq!(reply.note(), "sidecar 已接受关停请求");
        server.join().unwrap();
    }

    #[test]
    fn post_shutdown_rejects_spa_fallback_200_html() {
        // 今天线上真实形态：全局 SPA 兜底把未放行的路径回 200 + index.html，旧实现会误判为已受理
        let (port, server) = fake_server(http_response(
            "HTTP/1.1 200 OK",
            "text/html; charset=utf-8",
            "<html><body><div id=app></div></body></html>",
        ));
        let reply = post_shutdown(port, Duration::from_secs(2));
        match &reply {
            ShutdownReply::Rejected { status, detail } => {
                assert_eq!(*status, 200);
                assert!(detail.contains("text/html"), "detail={detail}");
                assert!(detail.contains("<html>"), "detail={detail}");
            }
            other => panic!("expected Rejected, got {other:?}"),
        }
        let note = reply.note();
        assert!(note.contains("未被接受") && note.contains("status=200"), "note={note}");
        assert!(note.contains("继续等进程退出，超时强杀"), "note={note}");
        server.join().unwrap();
    }

    #[test]
    fn post_shutdown_rejects_2xx_json_without_accepted_true() {
        for body in [r#"{"accepted":false}"#, r#"{"ok":true}"#, "{}"] {
            let (port, server) =
                fake_server(http_response("HTTP/1.1 200 OK", "application/json", body));
            match post_shutdown(port, Duration::from_secs(2)) {
                ShutdownReply::Rejected { status, detail } => {
                    assert_eq!(status, 200);
                    assert!(detail.contains("accepted:true"), "body={body} detail={detail}");
                }
                other => panic!("body={body}: expected Rejected, got {other:?}"),
            }
            server.join().unwrap();
        }
        // 空的 200（旧实现把它当成功）同样未被受理
        let (port, server) = fake_server(http_response("HTTP/1.1 200 OK", "text/plain", ""));
        assert!(matches!(
            post_shutdown(port, Duration::from_secs(2)),
            ShutdownReply::Rejected { status: 200, .. }
        ));
        server.join().unwrap();
    }

    #[test]
    fn post_shutdown_rejects_non_2xx_with_status() {
        for (status_line, code) in [
            ("HTTP/1.1 415 Unsupported Media Type", 415u16),
            ("HTTP/1.1 403 Forbidden", 403),
        ] {
            let (port, server) = fake_server(http_response(status_line, "text/plain", "nope"));
            match post_shutdown(port, Duration::from_secs(2)) {
                ShutdownReply::Rejected { status, detail } => {
                    assert_eq!(status, code);
                    assert!(detail.contains("nope"), "detail={detail}");
                }
                other => panic!("{code}: expected Rejected, got {other:?}"),
            }
            server.join().unwrap();
        }
    }

    #[test]
    fn post_shutdown_reports_malformed_when_server_never_answers() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 1024];
            let _ = stream.read(&mut buf);
            std::thread::sleep(Duration::from_millis(500));
        });
        match post_shutdown(port, Duration::from_millis(150)) {
            ShutdownReply::Malformed { reason } => {
                assert!(reason.contains("超时"), "reason={reason}");
            }
            other => panic!("expected Malformed, got {other:?}"),
        }
        server.join().unwrap();
    }

    #[test]
    fn reply_body_is_capped() {
        let huge = format!(r#"{{"accepted":true,"pad":"{}"}}"#, "x".repeat(MAX_REPLY_BODY));
        let (port, server) = fake_server(http_response("HTTP/1.1 200 OK", "application/json", &huge));
        let reply = post_json(
            &format!("127.0.0.1:{port}"),
            SHUTDOWN_PATH,
            SHUTDOWN_BODY,
            Duration::from_secs(2),
        )
        .unwrap();
        assert_eq!(reply.body.len(), MAX_REPLY_BODY);
        // 被截断 → JSON 不完整 → 不得当成已受理，且日志片段也有上限
        assert!(matches!(
            classify_shutdown_reply(&reply),
            ShutdownReply::Rejected { status: 200, .. }
        ));
        assert!(body_snippet(&reply.body).len() <= REPLY_SNIPPET_BYTES + '…'.len_utf8());
        server.join().unwrap();
    }

    #[test]
    fn body_snippet_flattens_and_marks_truncation() {
        assert_eq!(body_snippet("  <html>\n\t<body>hi</body></html>  "), "<html> <body>hi</body></html>");
        assert_eq!(body_snippet("   "), "（空）");
        let long = body_snippet(&"a".repeat(REPLY_SNIPPET_BYTES * 2));
        assert!(long.ends_with('…'));
        assert_eq!(long.chars().filter(|c| *c == 'a').count(), REPLY_SNIPPET_BYTES);
        // 多字节 UTF-8 不被截断成半个字符
        let cjk = body_snippet(&"中".repeat(REPLY_SNIPPET_BYTES));
        assert!(cjk.chars().all(|c| c == '中' || c == '…'));
    }

    #[test]
    fn shutdown_followup_keeps_original_wait_plan_when_not_accepted() {
        let full = Duration::from_secs(20);
        let replies = [
            ShutdownReply::Rejected { status: 200, detail: "响应体不是 JSON".into() },
            ShutdownReply::Malformed { reason: "连接失败".into() },
            ShutdownReply::Accepted,
        ];
        for reply in replies {
            // 未被接受也照旧等满原超时（超时再强杀），不缩短、不跳过
            let followup = shutdown_followup(&reply, Some(5100), full);
            assert_eq!(followup.wait, full);
            assert_eq!(followup.note, reply.note());
        }
    }

    #[test]
    fn post_shutdown_fails_gracefully_when_nothing_listening() {
        // 先绑定拿一个空闲端口再释放——无监听方，连接被感应返回 Malformed（「sidecar 不在跑」时不会走到这里，但失败只记日志）。
        let port = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap().port()
        };
        assert!(matches!(
            post_shutdown(port, Duration::from_secs(1)),
            ShutdownReply::Malformed { .. }
        ));
    }

    // —— 进程等待 / 强杀（真进程，Unix） ——

    #[cfg(unix)]
    fn spawn_sleep(secs: &str) -> Child {
        use std::os::unix::process::CommandExt;
        let mut cmd = Command::new("sleep");
        cmd.arg(secs).process_group(0);
        cmd.spawn().unwrap()
    }

    #[cfg(unix)]
    #[test]
    fn wait_timeout_returns_true_after_child_exits() {
        let mut child = spawn_sleep("0.2");
        assert!(wait_timeout(&mut child, Duration::from_secs(5)));
    }

    #[cfg(unix)]
    #[test]
    fn wait_timeout_times_out_then_kill_process_group() {
        let mut child = spawn_sleep("30");
        assert!(!wait_timeout(&mut child, Duration::from_millis(100)));
        kill_process_group(&mut child);
        // 强杀后立即收尸：缓存的状态让后续等待直接返回 true，无残留
        assert!(wait_timeout(&mut child, Duration::from_secs(2)));
        // 已收尸再杀是 no-op（pid 回收后不得误杀）
        kill_process_group(&mut child);
    }
}
