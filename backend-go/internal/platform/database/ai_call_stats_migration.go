package database

import "gorm.io/gorm"

// 三条语句均幂等（SET UNLOGGED / DROP INDEX IF EXISTS / CREATE TABLE IF NOT EXISTS），
// 故合并为一个 RunOutsideTx 迁移；失败不记版本、下次重试。
func aiCallStatsMigration() Migration {
	return Migration{
		Version:      "20261219_0001",
		Description:  "alter-table + drop-index + create-table | ai_call_logs / ai_call_stats_hourly / idx_ai_call_logs_success | 原因 async-ai-call-logs-failures-only：日志表改 UNLOGGED 省 WAL、删无查询使用的死索引、计数表喂观测统计 | 回退：SET LOGGED + 重建索引 + DROP TABLE ai_call_stats_hourly",
		RunOutsideTx: true,
		Up: func(db *gorm.DB) error {
			if db.Name() != "postgres" {
				return nil
			}
			for _, stmt := range []string{
				"ALTER TABLE ai_call_logs SET UNLOGGED",
				"DROP INDEX IF EXISTS idx_ai_call_logs_success",
				`CREATE TABLE IF NOT EXISTS ai_call_stats_hourly (
    bucket_start timestamptz NOT NULL,
    capability text NOT NULL,
    route_name text NOT NULL,
    provider_name text NOT NULL,
    model text NOT NULL,
    calls bigint NOT NULL DEFAULT 0,
    failures bigint NOT NULL DEFAULT 0,
    degraded bigint NOT NULL DEFAULT 0,
    latency_sum_ms bigint NOT NULL DEFAULT 0,
    prompt_tokens bigint NOT NULL DEFAULT 0,
    completion_tokens bigint NOT NULL DEFAULT 0,
    unlogged bigint NOT NULL DEFAULT 0,
    dropped bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (bucket_start, capability, route_name, provider_name, model)
 )`,
			} {
				if err := db.Exec(stmt).Error; err != nil {
					return err
				}
			}
			return nil
		},
	}
}
