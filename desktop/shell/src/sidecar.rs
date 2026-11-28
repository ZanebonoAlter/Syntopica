//! sidecar（本地后端）进程管理、stdout 生命周期事件解析与关停。
//!
//! 壳以独立进程组 spawn Go 服务端，逐行解析其 stdout 事件（`listening` / `ready`），
//! 非事件行转发壳 stderr；关停用标准库 `TcpStream` 手写环回 HTTP/1.1 POST。
//! 本模块不依赖 tauri：事件循环的状态迁移（`transition`）与关停计划（`shutdown_plan`）可纯单测。

use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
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

/// stdout 生命周期事件。`Other` = 可解析且带 `event` 字段、但壳不消费（如 shutdown）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Event {
    Listening { port: u16 },
    Ready { port: u16 },
    Other,
}

/// 事件循环的输入：一行事件、进程退出，或就绪等待到期。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Signal {
    Event(Event),
    Exited(Option<i32>),
    Timeout,
}

#[derive(Debug)]
pub enum LaunchError {
    NotFound(PathBuf),
    Spawn(std::io::Error),
}

impl LaunchError {
    pub fn reason(&self) -> String {
        match self {
            LaunchError::NotFound(path) => {
                format!("启动失败（未找到 sidecar 二进制：{}）", path.display())
            }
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
        _ => Some(Event::Other),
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
            Decision::None
        }
        Signal::Event(Event::Ready { port }) => {
            state.port = Some(port);
            state.ready = true;
            Decision::Navigate(app_url(port))
        }
        Signal::Event(Event::Other) => Decision::None,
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

/// 运行中的 sidecar：`Child` 由退出监视线程与关停序列共享。
pub struct Sidecar {
    pub child: Arc<Mutex<Child>>,
    pub events: Receiver<Signal>,
}

/// spawn sidecar：独立进程组（Unix）、注入随机环回端口与父进程号、stdout 走管道、stderr 继承。
/// 返回时两条后台线程已在跑：stdout 逐行解析转发、进程退出轮询；二者都经 `events` 回报。
pub fn spawn_local(bin: &Path, cwd: &Path) -> Result<Sidecar, LaunchError> {
    if !bin.is_file() {
        return Err(LaunchError::NotFound(bin.to_path_buf()));
    }
    let mut command = Command::new(bin);
    command
        .current_dir(cwd)
        .env(LISTEN_ADDR_ENV, LISTEN_ADDR)
        .env(PARENT_PID_ENV, std::process::id().to_string())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command.spawn().map_err(LaunchError::Spawn)?;
    let Some(stdout) = child.stdout.take() else {
        // 拿不到管道就无法发现就绪：立刻收掉，不留孤儿
        let _ = child.kill();
        let _ = child.wait();
        return Err(LaunchError::Spawn(std::io::Error::other("stdout 管道不可用")));
    };
    let child = Arc::new(Mutex::new(child));
    let (tx, rx) = mpsc::channel::<Signal>();
    let tx_reader = tx.clone();
    let waiter = child.clone();
    std::thread::spawn(move || read_stdout(stdout, tx_reader));
    std::thread::spawn(move || watch_exit(waiter, tx));
    Ok(Sidecar { child, events: rx })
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

/// 构造一次环回 HTTP/1.1 POST 请求字节（不引入 HTTP 客户端依赖）。
pub fn build_http_post(addr: &str, path: &str, body: &str) -> Vec<u8> {
    format!(
        "POST {path} HTTP/1.1\r\nHost: {addr}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
    .into_bytes()
}

/// 发送环回 HTTP POST，只读状态行，返回状态码。
pub fn post_json(addr: &str, path: &str, body: &str, timeout: Duration) -> Result<u16, String> {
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

    let mut reader = BufReader::new(stream);
    let mut status_line = String::new();
    reader
        .read_line(&mut status_line)
        .map_err(|e| format!("读取失败：{e}"))?;
    crate::nav::parse_status_line(status_line.trim()).ok_or_else(|| "响应不是 HTTP".to_string())
}

/// 向 sidecar 发关停请求：POST `/admin/shutdown`，2xx 视为已受理。
pub fn post_shutdown(port: u16, timeout: Duration) -> Result<(), String> {
    let code = post_json(
        &format!("127.0.0.1:{port}"),
        SHUTDOWN_PATH,
        SHUTDOWN_BODY,
        timeout,
    )?;
    if (200..300).contains(&code) {
        Ok(())
    } else {
        Err(format!("服务端返回状态 {code}"))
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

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
    fn parse_other_event_name_is_recognized_but_ignored() {
        assert_eq!(
            parse_event(r#"{"event":"shutdown","reason":"signal"}"#),
            Some(Event::Other)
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
            Decision::None
        );
        assert_eq!(st.port, Some(5101));
        assert!(!st.ready);
        assert_eq!(
            transition(&mut st, Signal::Event(Event::Ready { port: 5101 })),
            Decision::Navigate("http://127.0.0.1:5101/".into())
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
            transition(&mut LoopState::default(), Signal::Event(Event::Other)),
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

    #[test]
    fn post_json_reads_status_line_from_fake_server() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 1024];
            let n = stream.read(&mut buf).unwrap();
            let request = String::from_utf8_lossy(&buf[..n]).to_string();
            assert!(request.starts_with("POST /admin/shutdown HTTP/1.1\r\n"));
            assert!(request.contains(&format!("Content-Length: {}", SHUTDOWN_BODY.len())));
            assert!(request.ends_with(SHUTDOWN_BODY));
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n")
                .unwrap();
        });

        let code =
            post_json(&addr.to_string(), SHUTDOWN_PATH, SHUTDOWN_BODY, Duration::from_secs(2)).unwrap();
        assert_eq!(code, 200);
        server.join().unwrap();
    }

    #[test]
    fn post_shutdown_fails_gracefully_when_nothing_listening() {
        // 先绑定拿一个空闲端口再释放——无监听方，连接被感应返回 Err（「sidecar 不在跑」时不会走到这里，但失败只记日志）。
        let port = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap().port()
        };
        assert!(post_shutdown(port, Duration::from_secs(1)).is_err());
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
