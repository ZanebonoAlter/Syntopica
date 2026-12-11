package database

import (
	"fmt"
	"time"

	"gorm.io/gorm"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/config"
	"syntopica-backend/internal/platform/logging"
)

var DB *gorm.DB

var openPostgres = connectPostgres
var runDatabaseMigrations = RunMigrations

// newGormConfig 是生产连接配置（SlowLogger + 迁移时禁用外键约束）。
func newGormConfig() *gorm.Config {
	return &gorm.Config{
		Logger:                                   NewSlowLogger(200 * time.Millisecond),
		DisableForeignKeyConstraintWhenMigrating: true,
		NowFunc: func() time.Time {
			return time.Now().In(models.ShanghaiTZ)
		},
	}
}

// Connect 打开 PostgreSQL 连接（不跑迁移）。main 在监听前调用，失败即非零退出
// （快速失败）；AutoMigrate / 版本化迁移挪到监听之后由 main 单独计时执行。
func Connect(cfg *config.Config) error {
	db, err := openPostgres(cfg, newGormConfig())
	if err != nil {
		return err
	}
	DB = db
	return nil
}

func InitDB(cfg *config.Config) error {
	if err := Connect(cfg); err != nil {
		return err
	}

	// Phase 1: AutoMigrate — syncs all model tables/columns on every startup.
	// Handles ADD COLUMN and CREATE TABLE automatically. Never drops or alters.
	if err := RunAutoMigrate(DB); err != nil {
		logging.Warnf("AutoMigrate warning (non-fatal): %v", err)
	}

	// Phase 2: Versioned migrations — for operations AutoMigrate can't handle:
	// extensions (pgvector), indexes, triggers, data migrations, column drops.
	if err := runDatabaseMigrations(DB); err != nil {
		return fmt.Errorf("run database migrations: %w", err)
	}

	logging.Infof("Database initialized successfully")
	return nil
}
