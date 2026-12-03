//! 目标地址解析与本地配置读写。
//!
//! 远程优先级（spec: 窗口按配置地址装载现有 SPA）：
//!   启动参数 --server-url > 环境变量 SYNTOPICA_SERVER_URL > 用户本地配置 > 默认值。
//! 本地模式：`--local` / `SYNTOPICA_LOCAL=1`，或壳旁边有发布包 `app\` 目录时进入；
//!   显式 `--server-url`（哪怕非法）不触发发布包自动本地模式。
//!   sidecar 二进制取 `SYNTOPICA_SIDECAR_BIN`（缺省发布包 `app\syntopica-server[.exe]`），
//!   工作目录取 `SYNTOPICA_SIDECAR_CWD`（缺省二进制所在目录）。

use std::path::{Path, PathBuf};

pub const ENV_VAR: &str = "SYNTOPICA_SERVER_URL";
pub const LOCAL_ENV: &str = "SYNTOPICA_LOCAL";
pub const SIDECAR_BIN_ENV: &str = "SYNTOPICA_SIDECAR_BIN";
pub const SIDECAR_CWD_ENV: &str = "SYNTOPICA_SIDECAR_CWD";
pub const DEFAULT_URL: &str = "http://127.0.0.1:5100/";
const CONFIG_FILE: &str = "shell.json";
const SIDECAR_BIN_NAME: &str = "syntopica-server";
/// 发布包布局：顶层只有壳这一个 exe，服务端、pgsql、configs、frontend 都在 `app\` 下。
pub const BUNDLE_APP_DIR: &str = "app";
#[cfg(target_os = "windows")]
const APP_DIR: &str = "Syntopica";
#[cfg(not(target_os = "windows"))]
const APP_DIR: &str = ".syntopica";

/// 地址来源，用于日志与失败页展示。
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub enum Source {
    Arg,
    Env,
    File,
    Default,
}

impl Source {
    pub fn label(self) -> &'static str {
        match self {
            Source::Arg => "启动参数",
            Source::Env => "环境变量",
            Source::File => "本地配置",
            Source::Default => "默认值",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Resolved {
    pub url: String,
    pub source: Source,
}

/// 本地模式下的 sidecar 启动参数。
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct SidecarSpec {
    pub bin: PathBuf,
    pub cwd: PathBuf,
    /// 发布包的 `app\` 目录；开发态本地模式为 `None`，不做包完整性检查。
    pub bundle_app: Option<PathBuf>,
}

/// 壳的装载模式：远程（既有）或本地（spawn sidecar）。
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub enum Mode {
    Remote(Resolved),
    Local(SidecarSpec),
}

/// 应用数据目录：Windows 用 `%LOCALAPPDATA%\Syntopica`，其他平台用 `~/.syntopica`。
pub fn data_dir() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        std::env::var_os("LOCALAPPDATA").map(|p| PathBuf::from(p).join(APP_DIR))
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var_os("HOME").map(|p| PathBuf::from(p).join(APP_DIR))
    }
}

pub fn config_path() -> Option<PathBuf> {
    data_dir().map(|d| d.join(CONFIG_FILE))
}

/// 壳可执行文件所在目录（本地模式缺省 sidecar 二进制位置）。
pub fn exe_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf))
        .unwrap_or_else(|| PathBuf::from("."))
}

/// 解析用的环境变量集合（进程读取或测试注入）。
#[derive(Debug, Default, Clone)]
pub struct Env {
    pub server_url: Option<String>,
    pub local: Option<String>,
    pub sidecar_bin: Option<String>,
    pub sidecar_cwd: Option<String>,
}

impl Env {
    /// 从当前进程环境读取。
    pub fn from_process() -> Self {
        Self {
            server_url: std::env::var(ENV_VAR).ok(),
            local: std::env::var(LOCAL_ENV).ok(),
            sidecar_bin: std::env::var(SIDECAR_BIN_ENV).ok(),
            sidecar_cwd: std::env::var(SIDECAR_CWD_ENV).ok(),
        }
    }
}

/// 归一化并校验地址；空值返回 `Ok(None)`（视为未提供，交由下一优先级）。
/// 长度上限 8KB：防配置文件/参数里塞入异常长串（浏览器实际可用上限远高于此，这只是壳层防御）。
pub const MAX_URL_LEN: usize = 8 * 1024;

pub fn normalize(raw: &str) -> Result<Option<String>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() > MAX_URL_LEN {
        return Err(format!("地址过长（>{MAX_URL_LEN} 字符）"));
    }
    let url = tauri::Url::parse(trimmed).map_err(|e| format!("地址无法解析：{e}"))?;
    match url.scheme() {
        "http" | "https" => {}
        other => return Err(format!("仅支持 http/https，当前为 {other}")),
    }
    if url.host_str().unwrap_or("").is_empty() {
        return Err("地址缺少主机名".to_string());
    }
    Ok(Some(url.to_string()))
}

/// 从启动参数中取 `--server-url <value>` 或 `--server-url=<value>`。
pub fn arg_value(args: &[String]) -> Option<String> {
    let mut iter = args.iter();
    while let Some(a) = iter.next() {
        if let Some(v) = a.strip_prefix("--server-url=") {
            return Some(v.to_string());
        }
        if a == "--server-url" {
            return iter.next().cloned();
        }
    }
    None
}

/// 布尔开关 `--local` 是否出现。
pub fn has_local_flag(args: &[String]) -> bool {
    args.iter().any(|a| a == "--local")
}

/// sidecar 可执行文件名（Windows 带 `.exe`）。
pub fn sidecar_file_name() -> String {
    let mut name = String::from(SIDECAR_BIN_NAME);
    if cfg!(windows) {
        name.push_str(".exe");
    }
    name
}

/// `base` 是壳所在目录时，发布包的 `app\` 目录。
pub fn bundled_app_dir(base: &Path) -> PathBuf {
    base.join(BUNDLE_APP_DIR)
}

/// `base` 是壳所在目录时，按发布包布局摆放的 sidecar 路径（`app\syntopica-server[.exe]`）。
pub fn bundled_sidecar(base: &Path) -> PathBuf {
    bundled_app_dir(base).join(sidecar_file_name())
}

/// 解析最终装载模式。`saved` 为本地配置里的原始文本。
///
/// 合法 `--server-url` 优先于本地模式；否则显式本地开关或发布包布局进本地；
/// 再否则沿用既有远程链路（env / saved / default）。
pub fn resolve(args: &[String], env: Env, saved: Option<String>) -> Mode {
    resolve_in(args, env, saved, &exe_dir())
}

/// `base` 是壳所在目录：它决定 sidecar 的默认位置，也决定是否按发布包布局自动进本地模式。
///
/// 发布包顶层只有壳这一个 exe，用户双击时不会带任何参数。只要 `app\` 目录在就按本地模式处理，
/// 缺文件由 spawn 前的完整性检查报到失败页；环境变量与旧配置文件里的远程地址都不认。
/// 命令行只要出现 `--server-url` 就不参与自动本地判定，非法值也落回远程失败页；显式 `--local` /
/// `SYNTOPICA_LOCAL=1` 仍可强制本地。
pub fn resolve_in(args: &[String], env: Env, saved: Option<String>, base: &Path) -> Mode {
    if let Some(raw) = arg_value(args) {
        if let Ok(Some(url)) = normalize(&raw) {
            return Mode::Remote(Resolved { url, source: Source::Arg });
        }
    }
    let explicit_server_url = args
        .iter()
        .any(|arg| arg == "--server-url" || arg.starts_with("--server-url="));
    let app_dir = bundled_app_dir(base);
    let bundled_here = app_dir.is_dir();
    let auto_local = bundled_here && !explicit_server_url;
    if has_local_flag(args) || env.local.as_deref() == Some("1") || auto_local {
        let bin = env
            .sidecar_bin
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
            .or_else(|| bundled_here.then_some(bundled_sidecar(base)))
            .unwrap_or_else(|| base.join(sidecar_file_name()));
        let cwd = env
            .sidecar_cwd
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| bin.parent().map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from(".")));
        return Mode::Local(SidecarSpec {
            bin,
            cwd,
            bundle_app: bundled_here.then_some(app_dir),
        });
    }
    let candidates = [(env.server_url, Source::Env), (saved, Source::File)];
    for (value, source) in candidates {
        if let Some(raw) = value {
            if let Ok(Some(url)) = normalize(&raw) {
                return Mode::Remote(Resolved { url, source });
            }
        }
    }
    Mode::Remote(Resolved {
        url: DEFAULT_URL.to_string(),
        source: Source::Default,
    })
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
struct SavedConfig {
    #[serde(default)]
    server_url: Option<String>,
}

/// 读取本地配置；文件不存在或内容损坏时返回 `None`（损坏时不覆写原文件）。
pub fn load_saved() -> Option<String> {
    read_config(&config_path()?).ok().flatten()
}

/// 路径参数化的读取：`Ok(None)` = 文件不存在；`Err` = 存在但损坏（调用方回退且不覆写）。
fn read_config(path: &std::path::Path) -> Result<Option<String>, ()> {
    let text = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(()),
    };
    let parsed: SavedConfig = serde_json::from_str(&text).map_err(|_| ())?;
    Ok(parsed.server_url)
}

/// 原子写入（临时文件 + rename），避免并发写出现半截 JSON。
pub fn save(url: &str) -> Result<(), String> {
    let dir = data_dir().ok_or_else(|| "无法确定应用数据目录".to_string())?;
    write_config(&dir.join(CONFIG_FILE), url)
}

/// 路径参数化的写入（测试与 `save` 共用）。
fn write_config(path: &std::path::Path, url: &str) -> Result<(), String> {
    let dir = path.parent().ok_or_else(|| "路径缺少父目录".to_string())?;
    std::fs::create_dir_all(dir).map_err(|e| format!("创建目录失败：{e}"))?;
    let tmp = dir.join(format!("{}.tmp", path.file_name().and_then(|n| n.to_str()).unwrap_or(CONFIG_FILE)));
    let body = serde_json::to_string_pretty(&SavedConfig {
        server_url: Some(url.to_string()),
    })
    .map_err(|e| format!("序列化失败：{e}"))?;
    std::fs::write(&tmp, body).map_err(|e| format!("写入失败：{e}"))?;
    std::fs::rename(&tmp, path).map_err(|e| format!("写入失败：{e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    fn env(server: Option<&str>) -> Env {
        Env {
            server_url: server.map(str::to_string),
            ..Env::default()
        }
    }

    fn as_remote(mode: Mode) -> Resolved {
        match mode {
            Mode::Remote(r) => r,
            other => panic!("expected Remote, got {other:?}"),
        }
    }

    #[test]
    fn arg_wins_over_everything() {
        let r = as_remote(resolve(
            &args(&["--server-url", "http://10.0.0.5:5100/"]),
            env(Some("http://env:5100/")),
            Some("http://file:5100/".into()),
        ));
        assert_eq!(r.url, "http://10.0.0.5:5100/");
        assert_eq!(r.source, Source::Arg);
    }

    #[test]
    fn arg_equals_form_is_supported() {
        let r = as_remote(resolve(
            &args(&["--server-url=http://10.0.0.6:5100/"]),
            Env::default(),
            None,
        ));
        assert_eq!(r.url, "http://10.0.0.6:5100/");
        assert_eq!(r.source, Source::Arg);
    }

    #[test]
    fn env_wins_over_file() {
        let r = as_remote(resolve(
            &[],
            env(Some("http://env:5100/")),
            Some("http://file:5100/".into()),
        ));
        assert_eq!(r.url, "http://env:5100/");
        assert_eq!(r.source, Source::Env);
    }

    #[test]
    fn file_used_when_no_arg_or_env() {
        let r = as_remote(resolve(&[], Env::default(), Some("http://file:5100/".into())));
        assert_eq!(r.url, "http://file:5100/");
        assert_eq!(r.source, Source::File);
    }

    #[test]
    fn default_when_nothing_provided() {
        let r = as_remote(resolve(&[], Env::default(), None));
        assert_eq!(r.url, DEFAULT_URL);
        assert_eq!(r.source, Source::Default);
    }

    #[test]
    fn blank_and_whitespace_fall_through() {
        let r = as_remote(resolve(&args(&["--server-url", "   "]), env(Some("\t")), None));
        assert_eq!(r.source, Source::Default);
        assert_eq!(r.url, DEFAULT_URL);
    }

    #[test]
    fn invalid_arg_falls_through_to_next_level() {
        let r = as_remote(resolve(
            &args(&["--server-url", "10.0.0.5:5100"]),
            env(Some("http://env:5100/")),
            None,
        ));
        assert_eq!(r.url, "http://env:5100/");
        assert_eq!(r.source, Source::Env);
    }

    // —— 本地模式：四条优先级与缺省值 ——

    #[test]
    fn explicit_server_url_beats_local_flag_and_env() {
        let r = as_remote(resolve(
            &args(&["--local", "--server-url", "http://10.0.0.7:5100/"]),
            Env { local: Some("1".into()), ..Env::default() },
            None,
        ));
        assert_eq!(r.url, "http://10.0.0.7:5100/");
        assert_eq!(r.source, Source::Arg);
    }

    #[test]
    fn local_flag_enters_local_mode_with_defaults() {
        let mode = resolve(&args(&["--local"]), Env::default(), Some("http://file:5100/".into()));
        match mode {
            Mode::Local(spec) => {
                assert_eq!(spec.bin, exe_dir().join(sidecar_file_name()));
                assert_eq!(spec.cwd, exe_dir());
            }
            other => panic!("expected Local, got {other:?}"),
        }
    }

    #[test]
    fn local_env_enters_local_mode() {
        let mode = resolve(&[], Env { local: Some("1".into()), ..Env::default() }, None);
        assert!(matches!(mode, Mode::Local(_)));
    }

    #[test]
    fn local_env_other_value_not_local() {
        let mode = resolve(
            &[],
            Env {
                local: Some("0".into()),
                server_url: Some("http://env:5100/".into()),
                ..Env::default()
            },
            None,
        );
        let r = as_remote(mode);
        assert_eq!(r.url, "http://env:5100/");
    }

    #[test]
    fn local_env_overrides_bin_and_cwd() {
        let mode = resolve(
            &[],
            Env {
                local: Some("1".into()),
                sidecar_bin: Some("/opt/syntopica/server".into()),
                sidecar_cwd: Some("/opt/syntopica".into()),
                ..Env::default()
            },
            None,
        );
        match mode {
            Mode::Local(spec) => {
                assert_eq!(spec.bin, PathBuf::from("/opt/syntopica/server"));
                assert_eq!(spec.cwd, PathBuf::from("/opt/syntopica"));
            }
            other => panic!("expected Local, got {other:?}"),
        }
    }

    #[test]
    fn local_cwd_defaults_to_bin_dir() {
        let mode = resolve(
            &[],
            Env {
                local: Some("1".into()),
                sidecar_bin: Some("/opt/syntopica/server".into()),
                ..Env::default()
            },
            None,
        );
        match mode {
            Mode::Local(spec) => {
                assert_eq!(spec.bin, PathBuf::from("/opt/syntopica/server"));
                assert_eq!(spec.cwd, PathBuf::from("/opt/syntopica"));
            }
            other => panic!("expected Local, got {other:?}"),
        }
    }

    #[test]
    fn empty_sidecar_env_falls_back_to_defaults() {
        let mode = resolve(
            &[],
            Env {
                local: Some("1".into()),
                sidecar_bin: Some("  ".into()),
                ..Env::default()
            },
            None,
        );
        match mode {
            Mode::Local(spec) => assert_eq!(spec.bin, exe_dir().join(sidecar_file_name())),
            other => panic!("expected Local, got {other:?}"),
        }
    }

    /// 造一个按发布包布局摆放的临时目录（`app\syntopica-server[.exe]` 是个空文件）。
    fn bundle(tag: &str) -> (PathBuf, PathBuf) {
        let base = std::env::temp_dir().join(format!("syntopica-shell-{tag}-{}", std::process::id()));
        let bin = bundled_sidecar(&base);
        std::fs::create_dir_all(bin.parent().unwrap()).unwrap();
        std::fs::write(&bin, b"").unwrap();
        (base, bin)
    }

    /// 只造 `app\` 目录，不造 sidecar：模拟解压不完整或被杀毒隔离。
    fn empty_bundle(tag: &str) -> PathBuf {
        let base = std::env::temp_dir().join(format!("syntopica-shell-empty-{tag}-{}", std::process::id()));
        std::fs::create_dir_all(bundled_app_dir(&base)).unwrap();
        base
    }

    #[test]
    fn bundled_package_enters_local_mode_without_flags() {
        let (base, bin) = bundle("plain");
        let mode = resolve_in(&[], Env::default(), Some("http://file:5100/".into()), &base);
        match mode {
            Mode::Local(spec) => {
                assert_eq!(spec.bin, bin);
                assert_eq!(spec.cwd, base.join(BUNDLE_APP_DIR));
            }
            other => panic!("expected Local, got {other:?}"),
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn bundled_package_without_server_exe_still_enters_local_mode() {
        let base = empty_bundle("missing-server");
        let mode = resolve_in(&[], Env::default(), Some("http://file:5100/".into()), &base);
        match mode {
            Mode::Local(spec) => {
                assert_eq!(spec.bin, bundled_sidecar(&base));
                assert_eq!(spec.cwd, bundled_app_dir(&base));
                assert_eq!(spec.bundle_app, Some(bundled_app_dir(&base)));
            }
            other => panic!("expected Local, got {other:?}"),
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn bundled_package_ignores_remote_env_and_saved_config() {
        let (base, _) = bundle("ignore-remote");
        let mode = resolve_in(
            &[],
            env(Some("http://env:5100/")),
            Some("http://file:5100/".into()),
            &base,
        );
        assert!(matches!(mode, Mode::Local(_)), "发布包里的远程地址不得把双击带偏: {mode:?}");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn explicit_server_url_still_wins_in_bundled_package() {
        let (base, _) = bundle("explicit-url");
        let mode = resolve_in(
            &args(&["--server-url", "http://explicit:5100/"]),
            Env::default(),
            None,
            &base,
        );
        assert_eq!(as_remote(mode).url, "http://explicit:5100/");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn invalid_explicit_server_url_does_not_auto_enter_bundled_local_mode() {
        let (base, _) = bundle("invalid-url");
        let mode = resolve_in(
            &args(&["--server-url", "10.0.0.5:5100"]),
            env(Some("http://env:5100/")),
            Some("http://file:5100/".into()),
            &base,
        );
        let remote = as_remote(mode);
        assert_eq!(remote.url, "http://env:5100/");
        assert_eq!(remote.source, Source::Env);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn explicit_local_still_wins_over_invalid_server_url_in_bundle() {
        let (base, _) = bundle("invalid-url-local");
        let mode = resolve_in(
            &args(&["--local", "--server-url", "10.0.0.5:5100"]),
            Env::default(),
            None,
            &base,
        );
        assert!(matches!(mode, Mode::Local(_)), "显式 --local 仍应进入本地模式: {mode:?}");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn sidecar_env_still_overrides_bundled_location() {
        let (base, _) = bundle("sidecar-env");
        let mode = resolve_in(
            &[],
            Env { sidecar_bin: Some("/opt/other/server".into()), ..Env::default() },
            None,
            &base,
        );
        match mode {
            Mode::Local(spec) => assert_eq!(spec.bin, PathBuf::from("/opt/other/server")),
            other => panic!("expected Local, got {other:?}"),
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn without_bundled_sidecar_remote_rules_apply() {
        let base = std::env::temp_dir().join(format!("syntopica-shell-no-bundle-{}", std::process::id()));
        std::fs::create_dir_all(&base).unwrap();
        let mode = resolve_in(&[], env(Some("http://env:5100/")), None, &base);
        assert_eq!(as_remote(mode).url, "http://env:5100/");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn sidecar_file_name_has_exe_suffix_only_on_windows() {
        #[cfg(windows)]
        assert_eq!(sidecar_file_name(), "syntopica-server.exe");
        #[cfg(not(windows))]
        assert_eq!(sidecar_file_name(), "syntopica-server");
    }

    #[test]
    fn unsupported_scheme_is_rejected() {
        assert!(normalize("ftp://host:5100").is_err());
        assert!(normalize("file:///tmp/x").is_err());
    }

    #[test]
    fn missing_scheme_is_rejected() {
        assert!(normalize("10.11.12.55:5100").is_err());
    }

    #[test]
    fn ipv6_and_trailing_slash_normalized() {
        let v = normalize("http://[::1]:5100").unwrap().unwrap();
        assert_eq!(v, "http://[::1]:5100/");
        // 带路径时尾斜杠不追加
        let v = normalize("http://h:5100/app").unwrap().unwrap();
        assert_eq!(v, "http://h:5100/app");
        // 已有尾斜杠保持不变
        let v = normalize("http://h:5100/").unwrap().unwrap();
        assert_eq!(v, "http://h:5100/");
    }

    #[test]
    fn overlong_url_has_closed_verdict() {
        // ≤8KB 接受
        let ok = format!("http://host:5100/{}", "a".repeat(4 * 1024));
        assert!(normalize(&ok).unwrap().is_some());
        // >8KB 拒绝（壳层防御上限 MAX_URL_LEN）
        let bad = format!("http://host:5100/{}", "a".repeat(MAX_URL_LEN));
        assert!(normalize(&bad).is_err());
    }

    #[test]
    fn save_load_roundtrip_via_parameterized_paths() {
        let dir = std::env::temp_dir().join(format!("syntopica-cfg-{}-{}", std::process::id(), line!()));
        let path = dir.join(CONFIG_FILE);
        // 不存在 → Ok(None)
        assert_eq!(read_config(&path).unwrap(), None);
        // 写入 → 读回一致
        write_config(&path, "http://192.168.5.24:5100/").unwrap();
        assert_eq!(read_config(&path).unwrap(), Some("http://192.168.5.24:5100/".to_string()));
        // 覆写 → 读回新值，无残留 tmp
        write_config(&path, "http://10.11.12.55:5100/").unwrap();
        assert_eq!(read_config(&path).unwrap(), Some("http://10.11.12.55:5100/".to_string()));
        assert!(!dir.join(format!("{CONFIG_FILE}.tmp")).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_config_reports_error_and_is_not_overwritten() {
        let dir = std::env::temp_dir().join(format!("syntopica-cfg-{}-{}", std::process::id(), line!()));
        let path = dir.join(CONFIG_FILE);
        write_config(&path, "http://a:5100/").unwrap();
        std::fs::write(&path, "{ not json").unwrap();
        // 损坏 → Err（调用方回退且不覆写）
        assert!(read_config(&path).is_err());
        // 仅读不写：文件内容保持损坏原样（save 只由用户显式保存触发）
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not json");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn readonly_dir_yields_visible_error() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("syntopica-cfg-{}-{}", std::process::id(), line!()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o500)).unwrap();
        let err = write_config(&dir.join(CONFIG_FILE), "http://a:5100/");
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).unwrap();
        let _ = std::fs::remove_dir_all(&dir);
        assert!(err.is_err(), "只读目录写入应返回可见错误，实际 {err:?}");
    }
}
