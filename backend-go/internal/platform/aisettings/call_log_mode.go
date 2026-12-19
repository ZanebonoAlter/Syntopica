package aisettings

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"sync/atomic"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/logging"
)

type SuccessMode string

const (
	SuccessOff     SuccessMode = "off"
	SuccessSampled SuccessMode = "sampled"
	SuccessAll     SuccessMode = "all"
	callLogModeKey             = "ai_call_log_success_mode"
)

func (m SuccessMode) Valid() bool { return m == SuccessOff || m == SuccessSampled || m == SuccessAll }

var (
	cachedMode       atomic.Value
	modeMu           sync.Mutex // 刷新不能把保存前读到的旧值重新发布。
	dirtyModeWarning sync.Once
)

func CallLogSuccessMode() SuccessMode {
	if m, ok := cachedMode.Load().(SuccessMode); ok {
		return m
	}
	return SuccessOff
}

func LoadCallLogSuccessMode(ctx context.Context, db *gorm.DB) error {
	modeMu.Lock()
	defer modeMu.Unlock()
	var row models.AISettings
	result := db.WithContext(ctx).Where("key = ?", callLogModeKey).Limit(1).Find(&row)
	if result.Error != nil {
		return result.Error
	}
	var config struct {
		Mode SuccessMode `json:"mode"`
	}
	if result.RowsAffected == 0 {
		config.Mode = SuccessOff
	} else if json.Unmarshal([]byte(row.Value), &config) != nil || !config.Mode.Valid() {
		dirtyModeWarning.Do(func() { logging.Warnf("invalid %s, using off", callLogModeKey) })
		config.Mode = SuccessOff
	}
	cachedMode.Store(config.Mode)
	return nil
}

func SaveCallLogSuccessMode(ctx context.Context, db *gorm.DB, m SuccessMode) error {
	if !m.Valid() {
		return fmt.Errorf("invalid %s: %q", callLogModeKey, m)
	}
	modeMu.Lock()
	defer modeMu.Unlock()
	value, err := models.ToJSONValue(map[string]interface{}{"mode": m})
	if err != nil {
		return err
	}
	row := models.AISettings{Key: callLogModeKey, Value: value, Description: "普通 AI 成功调用日志记录模式"}
	if err := db.WithContext(ctx).Clauses(clause.OnConflict{
		Columns: []clause.Column{{Name: "key"}}, DoUpdates: clause.AssignmentColumns([]string{"value", "updated_at"}),
	}).Create(&row).Error; err != nil {
		return err
	}
	cachedMode.Store(m)
	return nil
}
