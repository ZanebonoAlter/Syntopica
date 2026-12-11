package app

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"time"
)

// lifecycleWriter 是生命周期事件的目标输出（stdout）。单测覆写为缓冲区捕获；
// 生产固定 os.Stdout——壳按行解析、只认带 event 字段的 JSON 行，其余转发日志。
var lifecycleWriter io.Writer = os.Stdout

// EmitLifecycle 向原 stdout 输出一行 JSON 生命周期事件（stage / listening / ready / shutdown）。
// 每个事件 MUST 独占一行且为合法 JSON；事件行之间允许夹杂其他普通输出，消费方
// 按行解析、忽略非事件行。
func EmitLifecycle(event string, fields map[string]any) {
	payload := make(map[string]any, len(fields)+1)
	for k, v := range fields {
		payload[k] = v
	}
	payload["event"] = event

	b, err := json.Marshal(payload)
	if err != nil {
		// 字段均为标量/映射，Marshal 不会失败；防御性兜底（不 panic、不污染 stdout）。
		return
	}
	_, _ = fmt.Fprintf(lifecycleWriter, "%s\n", b)
}

// StageTimer 记录启动各阶段耗时（毫秒），随 ready 事件 stages 输出。main 单 goroutine
// 顺序调用，无需加锁。
type StageTimer struct {
	stages map[string]int64 // 阶段名 → 毫秒
}

// NewStageTimer 创建空的阶段计时器。
func NewStageTimer() *StageTimer {
	return &StageTimer{stages: make(map[string]int64)}
}

// Run 计时执行 fn 并记录该阶段耗时。
func (t *StageTimer) Run(name string, fn func()) {
	start := time.Now()
	fn()
	t.stages[name] = time.Since(start).Milliseconds()
}

// Stages 返回阶段耗时副本（阶段名 → 毫秒）。
func (t *StageTimer) Stages() map[string]int64 {
	out := make(map[string]int64, len(t.stages))
	for k, v := range t.stages {
		out[k] = v
	}
	return out
}
