# UI 验证记录 · embedded-postgres-runtime

环境：树莓派 5（aarch64 / Debian 13），本机起一份隔离的边车（`DATABASE_MODE=embedded`、临时数据目录、假 `initdb` 让它停在初始化阶段，不碰任何真实数据库），页面由边车自带的静态托管提供；工具为 headless Chromium 152 + Playwright 1.58。实机部分为用户在 Windows 上用桌面包人工验证。

### A-1 首启期间显示启动屏【pass】

- 桌面视口 1440x900：页面居中显示转圈、「正在准备本地数据库（首次约 10–30 秒）」与阶段文案「初始化数据目录…」，无横向溢出。依据：`startup-screen-desktop.png`。
- 手机视口 390x844：同一文案，同样居中、无横向溢出。依据：`startup-screen-mobile.png`。
- 当边车 `/health` 返回 503 + `status=starting` + `stage=pg_initdb` 时出现；控制台仅两条 `/health` 503 的资源加载报错（启动态的预期现象），无其他报错。
- 显示条件、阶段文案映射、ready 后自动进入、非启动态失败不走启动屏：由 `front/app/composables/useDatabaseStartup.test.ts` 覆盖。

### A-2 关窗无残留、重开数据仍在【pass】

- 2026-12-03 用户用 [run 47092719068](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47092719068) 的桌面包在 Windows 上人工验证：新建测试分类 → 关窗 → 确认服务端与 PostgreSQL 都已退出 → 重新双击 → 分类仍在，回复「验证过没问题了」。
- 同一提交的 Windows CI 冒烟按 `postmaster.pid` 断言：postmaster 是包内 `postgres.exe`、关停回执 `accepted`、服务端退出码 0、进程退出、端口释放。

### A-3 初始化失败页带日志路径【未覆盖（真窗口未走到）】

- 原因：失败页是 Tauri 壳的窗口，树莓派无人在屏幕前，托管 Windows runner 起不了 WebView2 控制器（GUI 冒烟试过 5 次均卡在建控制器），本轮没有制造一次真机启动失败。
- 文案拼接由壳单测覆盖：`desktop/shell/src/main.rs` 的 `early_exit_reports_last_stage_and_event_log_path`（退出码 + 最后阶段或事件 + 日志路径；不知道的不编造）。用户下次撞见失败页时顺带看一眼即可。
