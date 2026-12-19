package database

import (
	"fmt"

	"gorm.io/gorm"
)

// retireTagMergeMigration implements 20261218_0001 (retire-tag-merge D3):
// drops the two retired tag-merge tables in one migration (the migration
// executor wraps Up + version-record in a single transaction).
//
// 不走 MIGRATIONS_ALLOW_DESTRUCTIVE 门控：本 change 的 intent 已明确授权删除
// （用户 2026-12-18 拍板「两个都删」），表内只有自动写入的建议/队列数据。
// 幂等：IF EXISTS 让「表已不存在」的库（新库 / 二次启动）照样成功、正常记录
// 版本号，不报错。
func retireTagMergeMigration() Migration {
	return Migration{
		Version:     "20261218_0001",
		Description: "drop-table | tag_merge_suggestions, merge_reembedding_queues | 原因 retire-tag-merge：标签合并功能整体下线（用户 2026-12-18 拍板） | 回退：两张表历史数据不可恢复，revert 提交后不再重建",
		Up: func(db *gorm.DB) error {
			if err := db.Exec(`DROP TABLE IF EXISTS tag_merge_suggestions`).Error; err != nil {
				return fmt.Errorf("drop retired tag_merge_suggestions table: %w", err)
			}
			if err := db.Exec(`DROP TABLE IF EXISTS merge_reembedding_queues`).Error; err != nil {
				return fmt.Errorf("drop retired merge_reembedding_queues table: %w", err)
			}
			return nil
		},
		Down: nil,
	}
}
