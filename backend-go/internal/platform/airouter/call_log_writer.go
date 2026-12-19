package airouter

import (
	"context"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"gorm.io/gorm"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/aisettings"
	"syntopica-backend/internal/platform/logging"
)

const callLogBatchSize = 50

// dataEnrichmentOperationPrefix 标记数据增强域调用（D13）：该域全链路重建依赖
// ai_call_logs 里的 prompt，成功行也始终落库，不受成功记录模式开关影响。
const dataEnrichmentOperationPrefix = "data_enrichment."

func alwaysLogged(operation string) bool {
	return strings.HasPrefix(operation, dataEnrichmentOperationPrefix)
}

var (
	callLogsMu            sync.Mutex
	callLogNotStartedWarn sync.Once
	callLogs              = newCallLogWriter(nil)
)

type CallLogWriter struct {
	db            *gorm.DB
	ch            chan models.AICallLog
	flushReq      chan chan struct{}
	stop, done    chan struct{}
	stopOnce      sync.Once
	seq, overflow atomic.Uint64
	stats         callStats
}

func newCallLogWriter(db *gorm.DB) *CallLogWriter {
	return &CallLogWriter{db: db, ch: make(chan models.AICallLog, 2048), flushReq: make(chan chan struct{}), stop: make(chan struct{}), done: make(chan struct{})}
}

// StartCallLogs 在启动任何 Router 使用者之前调用；允许重复绑定（测试接缝）：
// 同一个 db 且写入器仍在跑 → 无操作；换了 db → 旧实例短超时 FlushAndStop 排空停掉，
// 再用新 db 建实例替换全局 callLogs 并启动 goroutine。生产只在 runtime.go 调一次。
func StartCallLogs(db *gorm.DB) {
	if db == nil {
		return
	}
	callLogsMu.Lock()
	defer callLogsMu.Unlock()
	if callLogs.db == db && writerRunning(callLogs) {
		return
	}
	if old := callLogs; old.db != nil && writerRunning(old) {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		_ = old.FlushAndStop(ctx)
		cancel()
	}
	w := newCallLogWriter(db)
	w.refreshMode()
	callLogs = w
	go w.run()
}

func writerRunning(w *CallLogWriter) bool {
	if w == nil || w.db == nil {
		return false
	}
	select {
	case <-w.stop:
		return false
	default:
		return true
	}
}

// StopCallLogs 排空并停掉当前写入器，把全局 callLogs 恢复为停用态（db=nil）。
// 仅供测试在 t.Cleanup 里恢复全局状态使用；生产关停走 FlushCallLogs。
func StopCallLogs(ctx context.Context) error {
	callLogsMu.Lock()
	defer callLogsMu.Unlock()
	var err error
	if old := callLogs; old.db != nil {
		err = old.FlushAndStop(ctx)
	}
	callLogs = newCallLogWriter(nil)
	return err
}

// FlushCallLogsNow 同步排空批缓冲与待写队列并落库，但不停止写入器；测试在查库
// 断言 ai_call_logs 之前调用。停用态或已停止时无操作。
func FlushCallLogsNow() {
	callLogsMu.Lock()
	w := callLogs
	callLogsMu.Unlock()
	if w == nil || w.db == nil || !writerRunning(w) {
		return
	}
	ack := make(chan struct{})
	select {
	case w.flushReq <- ack:
	case <-w.done:
		return
	}
	select {
	case <-ack:
	case <-w.done:
	}
}

func FlushCallLogs(ctx context.Context) error {
	callLogsMu.Lock()
	w := callLogs
	callLogsMu.Unlock()
	return w.FlushAndStop(ctx)
}

func (w *CallLogWriter) FlushAndStop(ctx context.Context) error {
	if w.db == nil {
		return nil
	}
	w.stopOnce.Do(func() { close(w.stop) })
	select {
	case <-w.done:
		dropped := w.overflow.Swap(0)
		if dropped > 0 {
			logging.Warnf("ai_call_logs: shutdown dropped=%d", dropped)
		} else {
			logging.Infof("ai_call_logs: shutdown dropped=0")
		}
		return nil
	case <-ctx.Done():
		dropped := w.overflow.Swap(0) + uint64(len(w.ch))
		logging.Warnf("ai_call_logs: shutdown dropped=%d", dropped)
		return ctx.Err()
	}
}

// Submit 返回 true 仅表示普通成功被模式过滤；队列溢出单独计入 dropped。
func (w *CallLogWriter) Submit(row *models.AICallLog) bool {
	if w.db == nil {
		callLogNotStartedWarn.Do(func() {
			logging.Warnf("ai_call_logs: writer not started, audit rows are discarded")
		})
		return false
	}
	if row == nil {
		return false
	}
	select {
	case <-w.stop:
		w.stats.drop(*row)
		w.overflow.Add(1)
		return false
	default:
	}
	if row.Success && !row.MustLog && !alwaysLogged(row.Operation) {
		switch aisettings.CallLogSuccessMode() {
		case aisettings.SuccessOff:
			return true
		case aisettings.SuccessSampled:
			if w.seq.Add(1)%10 != 0 {
				return true
			}
		}
	}
	entry := *row
	if entry.CreatedAt.IsZero() {
		entry.CreatedAt = time.Now()
	}
	select {
	case w.ch <- entry:
	default:
		w.stats.drop(entry)
		w.overflow.Add(1)
	}
	return false
}

func (w *CallLogWriter) refreshMode() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := aisettings.LoadCallLogSuccessMode(ctx, w.db); err != nil {
		logging.Warnf("ai_call_logs: refresh success mode: %v", err)
	}
}

func (w *CallLogWriter) run() {
	defer close(w.done)
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	batch := make([]models.AICallLog, 0, callLogBatchSize)
	ticks := 0
	for {
		select {
		case row := <-w.ch:
			batch = append(batch, row)
			if len(batch) < callLogBatchSize {
				continue
			}
		case <-ticker.C:
			ticks++
		case ack := <-w.flushReq:
			// 测试接缝：把批缓冲与队列同步排到底并落库（含计数），不改变刷批语义。
			w.drain(batch)
			batch = batch[:0]
			close(ack)
			continue
		case <-w.stop:
			count := w.drainWithTimeout(batch, 5*time.Second)
			logging.Infof("ai_call_logs: shutdown flush rows=%d", count)
			return
		}
		w.flush(batch)
		batch = batch[:0]
		if ticks == 30 {
			w.refreshMode()
			ticks = 0
		}
	}
}

// HTTP 与 worker 已停止；不关闭生产者 channel，迟到的 Submit 也不会 panic。
func (w *CallLogWriter) drain(batch []models.AICallLog) int {
	return w.drainWithTimeout(batch, 10*time.Second)
}

func (w *CallLogWriter) drainWithTimeout(batch []models.AICallLog, timeout time.Duration) int {
	count := len(batch)
	for {
		select {
		case row := <-w.ch:
			count++
			batch = append(batch, row)
			if len(batch) == callLogBatchSize {
				w.flushWithTimeout(batch, timeout)
				batch = batch[:0]
			}
		default:
			w.flushWithTimeout(batch, timeout)
			return count
		}
	}
}

func (w *CallLogWriter) flush(batch []models.AICallLog) {
	w.flushWithTimeout(batch, 10*time.Second)
}

func (w *CallLogWriter) flushWithTimeout(batch []models.AICallLog, timeout time.Duration) {
	if n := w.overflow.Swap(0); n > 0 {
		logging.Warnf("ai_call_logs: queue full, dropped=%d", n)
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	db := w.db.WithContext(ctx)
	w.flushRows(db, batch)
	w.stats.flush(db)
}

func (w *CallLogWriter) flushRows(db *gorm.DB, batch []models.AICallLog) {
	var groups [2][]models.AICallLog
	for i := range batch {
		group := 0
		if batch[i].TokenUsage != "" {
			group = 1
		}
		groups[group] = append(groups[group], batch[i])
	}
	for i, rows := range groups {
		if len(rows) == 0 {
			continue
		}
		tx := db
		if i == 0 {
			tx = db.Omit("token_usage")
		} // 空串不是合法 JSONB，省略列保留 SQL NULL。
		if err := tx.CreateInBatches(&rows, min(len(rows), 500)).Error; err != nil {
			for _, row := range rows {
				w.stats.drop(row)
			}
			logging.Warnf("ai_call_logs: insert failed, dropped=%d: %v", len(rows), err)
		}
	}
}
