# harness-package Specification

## Purpose

定义 pi harness 包与消费方仓库的边界、包内布局、版本升级方式及最小可用配置，使包可以独立安装和复用，同时让消费方专有资源留在消费方仓库。

## Requirements

### Requirement: 包与消费方的边界

包 SHALL 只包含不依赖消费方项目结构的资源：扩展、`lib/`、只依赖 openspec 约定与 `.pi` 配置的脚本，以及这些资源的 smoke。包 MUST NOT 包含任何消费方项目的目录名、工具链、文档路径、schema 名、进程名或分片表。消费方专有脚本 MUST 留在消费方仓库，并通过 `harness.scripts.overrides` 以 `from: "repo"` 引用。

#### Scenario: 包内放通用脚本

- **WHEN** 包内加入一个只依赖 openspec 约定与 `.pi` 配置的通用脚本及其 smoke
- **THEN** 包边界检查通过，该脚本随包分发

#### Scenario: 包内出现消费方目录名

- **WHEN** 包内资源出现某一消费方项目专有的目录名
- **THEN** 包不变量检查失败，明确指出包内不得包含消费方项目结构

#### Scenario: 消费方专有脚本用 overrides 指回 repo

- **WHEN** 消费方在 `harness.scripts.overrides` 中将 `doc-impact.sh` 声明为 `{script: "scripts/harness/doc-impact.sh", from: "repo"}`
- **THEN** 该脚本从消费方仓库根解析，不从包内解析

#### Scenario: 包内缺脚本且未声明 override

- **WHEN** 默认来源为 `package`，包内不存在请求的脚本，且没有对应 override
- **THEN** 解析显式返回 `missing-script`，不静默跳过，也不猜测其他路径

### Requirement: 包根与包内布局

包根 SHALL 为仓库根。扩展 SHALL 位于 `extensions/`，脚本 SHALL 位于 `scripts/harness/`。`from: "package"` 的基准根 MUST 解析为包根，而不是 `extensions/`。包根 SHALL 从扩展自身位置推导，MUST NOT 从调用 cwd 推导。

#### Scenario: 包内解析

- **WHEN** `harness.scripts` 为 `{root: "scripts/harness", from: "package"}`，且包内存在 `x.sh`
- **THEN** 路径解析为 `<pkg>/scripts/harness/x.sh`

#### Scenario: extensions/lib 深层模块推导出包根

- **WHEN** 扩展模块位于 `<pkg>/extensions/lib/`
- **THEN** 包根推导为 `<pkg>/`，即 `extensions/lib/` 上两级

#### Scenario: 与 Syntopica 旧布局语义一致

- **WHEN** 扩展模块位于旧布局 `.pi/extensions/lib/`
- **THEN** 同一推导规则得到基准根 `.pi/`，不把 `.pi/extensions/` 误当作包根

### Requirement: 版本与升级

包 SHALL 使用语义版本并发布对应的 git tag。消费方升级 SHALL 通过切换到目标 tag、重新安装包并 reload 完成。包 MUST NOT 承诺正在运行的旧会话会自动热加载升级后的包。

#### Scenario: 安装指定 tag

- **WHEN** 消费方执行 `pi install git:<repo>@v0.1.0`
- **THEN** 消费方安装 `v0.1.0` 对应的包版本

#### Scenario: 升级后旧会话需要 reload

- **WHEN** 消费方已安装新 tag，但当前 pi 会话仍保留旧包加载状态
- **THEN** 新包在 reload 后生效，旧会话不会仅因安装完成而自动切换

### Requirement: 消费方最小可用

消费方只安装包，并在 `.pi/project.json` 中只写最小配置 `stack` 与 `harness.scripts.from: "package"` 时，门禁与约束注入 SHALL 正常工作。可选的 `qualityGate`、`devProcess` 与文档扫描目标未声明时，包 SHALL 按各自缺省处理：无自动门禁、不认领开发进程、不扫描未声明的文档树，并且各缺省提示只出现一次。包 MUST NOT 猜测消费方目录。

#### Scenario: 最小配置可用

- **WHEN** 消费方只声明有效 `stack` 与 `harness.scripts.from: "package"`，包内存在所需脚本
- **THEN** 门禁触发与约束注入使用包内脚本正常运行，执行 cwd 为消费方仓库根

#### Scenario: 什么都不配不猜目录

- **WHEN** 消费方未声明 `stack`、`qualityGate`、`devProcess` 或文档扫描目标
- **THEN** 两侧布局与文档扫描均不猜测目录，不派发自动门禁，不认领开发进程，并按各节缺省规则只提示一次
