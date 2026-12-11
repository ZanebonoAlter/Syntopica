## REMOVED Requirements

### Requirement: 单会话门禁资源上限

**Reason**: 限核（`GOMAXPROCS=2`、`--concurrency=2`）是 Syntopica 4 核机的项目事实，改由 `.pi/project.json` 的 `env` / `argv` 声明，引擎不再保证。vet 与 build 的串行由 `commands[]` 的顺序保证（见 `gate-command-config`）。

**Migration**: 在 Syntopica 的 `qualityGate` 后端侧配置 `env: {GOMAXPROCS:"2"}`，并在 lint 命令的 `argv` 中声明 `--concurrency=2`。
