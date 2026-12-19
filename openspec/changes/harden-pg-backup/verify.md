# 2026-12-15 验证

- openspec strict、脚本 bash -n 通过。临时目录模拟日志目录缺失+备份失败、过期、缺少配对、有效配对，前三项均调用 logger，最后一项成功。旧档下 check 非零，journalctl -t syntopica-backup 确认收到告警。crontab 写回前后逐字比较，04:00 run、每小时 :15 check。尚未跨日观察。
- 16:12:12 至 16:20:26 手动 run 成功，1,303,584,816 B，77 张表（reading_behaviors 815、translation_jobs 4、schema_migrations 111），保留七对，check 通过。结束时 load1 9.33（启动前 0.97，未做因果拆分），暂停追加重负载。
- 仅已验证目录及基线生成；未完成隔离整档还原。日志为本机 journal，不是外部推送。旧档不能补回已移除行为。
