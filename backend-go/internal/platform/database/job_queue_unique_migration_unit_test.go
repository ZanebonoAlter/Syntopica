package database

import (
	"testing"

	"gorm.io/gorm"
)

// fakeNonPostgresDialector satisfies gorm.Dialector without opening any
// connection: both migration guards read only Name() (after the nil check)
// before returning, so no SQL is ever issued against this handle.
type fakeNonPostgresDialector struct {
	gorm.Dialector
	name string
}

func (f fakeNonPostgresDialector) Name() string { return f.name }

// TestJobQueueUniqueMigrationsRegistered 非 Docker 单元测试（testcontainers 不可用的
// 环境下也能跑）：两个「同文章至多一条未完成作业」的部分唯一索引迁移必须
//
//   - 各自恰好注册一次（重复注册会让 RunMigrations 对同一版本重放）；
//   - 版本排在 20261120_0001（建 detection_jobs 表）之后，保证建索引时表已存在；
//   - 在非 postgres 方言上是 no-op——sqlite 模型单测由 AutoMigrate 建模，不该凭空
//     多出部分唯一索引（测试夹具自己按生产 DDL 建）。
func TestJobQueueUniqueMigrationsRegistered(t *testing.T) {
	for _, version := range []string{"20261120_0002", "20261120_0003"} {
		count := 0
		for _, m := range postgresMigrations() {
			if m.Version == version {
				count++
			}
		}
		if count != 1 {
			t.Fatalf("migration %s registered %d times, want exactly 1", version, count)
		}
		if version <= "20261120_0001" {
			t.Fatalf("migration %s must sort after 20261120_0001 (detection_jobs table creation)", version)
		}
	}
}

// TestJobQueueUniqueMigrationsSkipNonPostgres 守住方言守卫：非 postgres 句柄上两个
// Up 都是 no-op（不报错、不发 SQL）。不需要数据库：守卫在碰任何 SQL 之前就返回，
// 一个 nil Dialector 句柄同样必须安全返回。
func TestJobQueueUniqueMigrationsSkipNonPostgres(t *testing.T) {
	for _, tc := range []struct {
		name string
		up   func(*gorm.DB) error
	}{
		{"tag_jobs", tagJobUniqueMigration().Up},
		{"detection_jobs", detectionJobUniqueMigration().Up},
	} {
		t.Run(tc.name, func(t *testing.T) {
			nonPostgres := &gorm.DB{Config: &gorm.Config{
				Dialector: fakeNonPostgresDialector{name: "sqlite"},
			}}
			if err := tc.up(nonPostgres); err != nil {
				t.Fatalf("Up on a non-postgres dialect must be a no-op, got error: %v", err)
			}
			nilDialector := &gorm.DB{Config: &gorm.Config{}}
			if err := tc.up(nilDialector); err != nil {
				t.Fatalf("Up with a nil Dialector must be a no-op, got error: %v", err)
			}
		})
	}
}
