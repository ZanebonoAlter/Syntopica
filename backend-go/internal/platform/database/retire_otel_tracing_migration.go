package database

import (
	"fmt"

	"gorm.io/gorm"
)

// retireOtelTracingMigration implements 20261216_0001 (retire-otel-tracing D1/D2):
// drops the retired `otel_spans` table in one statement (the migration executor
// wraps Up + version-record in a single transaction).
//
// 不走 MIGRATIONS_ALLOW_DESTRUCTIVE 门控：本 change 的 intent 已明确授权，且该表
// 3 天 TTL、无 UI 消费、备份本就排除，没有「误删用户数据」面（design D2）。
// 幂等：IF EXISTS 让「表已不存在」的库（新库 / 二次启动 / 已手工删过）照样
// 成功、正常记录版本号，不报错。
func retireOtelTracingMigration() Migration {
	return Migration{
		Version:     "20261216_0001",
		Description: "drop-table | otel_spans | 原因 retire-otel-tracing：369 MB 无 UI 消费（仅调试 API，前端零引用） | 回退：revert 提交后 EnsureTracingTable 自动重建空表，历史 span 不可恢复（本就 3 天 TTL）",
		Up: func(db *gorm.DB) error {
			if err := db.Exec(`DROP TABLE IF EXISTS otel_spans`).Error; err != nil {
				return fmt.Errorf("drop retired otel_spans table: %w", err)
			}
			return nil
		},
		Down: nil,
	}
}
