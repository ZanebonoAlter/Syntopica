## REMOVED Requirements

### Requirement: 包与消费方的边界
**Reason**: Syntopica 不再分发独立 harness 包，不再用包边界限制项目内资源。
**Migration**: 将共用实现落到本仓 `.pi/extensions/` 与 `scripts/harness/`，保留项目专属脚本；同名脚本直接从本仓解析，保留通用钩子的覆盖和路径预检契约。

### Requirement: 包根与包内布局
**Reason**: 独立包的目录布局及从扩展位置推导包根的约定退役。
**Migration**: 扩展由本仓 `.pi/extensions/` 自动发现，钩子默认从本仓根下的 `scripts/harness/` 解析；`from: "package"` 只保留通用解析兼容，不要求安装独立包。

### Requirement: 版本与升级
**Reason**: 不再独立发布、安装或升级 harness 包。
**Migration**: 随项目提交更新本仓的扩展与脚本；切换时移除全局包条目，提交本仓文件后重启 pi-web，CLI 会话下次 reload 或新开进程时重新加载。本次不删除包目录。

### Requirement: 消费方最小可用
**Reason**: 不再支持「独立安装包 + 消费方最小配置」这一交付方式。
**Migration**: 使用本仓 `.pi/project.json` 和仓内钩子。项目布局、门禁命令、开发进程与文档扫描继续按各自配置及原有缺省处理，不因回迁而猜测目录或启用未配置的能力。
