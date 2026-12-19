<!-- ui-impact: none -->
## Why
日志目录消失导致 cron 未启动，行为事件原档缺失。
## What Changes
自建日志目录，失败和超期写系统日志，备份阅读行为。
## Capabilities
### Modified Capabilities
- `pg-scheduled-backup`: 覆盖、调度与失败监测。
## Impact
宿主 cron 与备份脚本；不改业务库。旧档不能补齐历史，保留七份。
