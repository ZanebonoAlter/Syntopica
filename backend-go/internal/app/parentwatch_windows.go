//go:build windows

package app

import (
	"syscall"

	"syntopica-backend/internal/platform/logging"
)

// WatchParentProcess 用内核进程句柄判断父进程是否还活着。
//
// 为什么不能只靠 stdin 管道：读到 EOF 的前提是壳在死前把管道写端关干净。任务管理器
// 结束进程、壳崩溃、被调试器接管都可能留下未关闭的写端，边车就一直读不到 EOF——实机
// 上「结束 Syntopica.exe 后 postgres 还在」就是这么来的（R-42）。进程句柄是内核对象，
// 父进程一终止就进入 signaled 状态，跟管道状态无关。
//
// expected ≤ 0 时不监视（服务器装法由 systemd/容器拉起，父进程先退属正常）。
func WatchParentProcess(expected int) {
	if expected <= 0 {
		logging.Warnf("SYNTOPICA_PARENT_PID=%d ignored (must be a positive integer)", expected)
		return
	}
	handle, err := syscall.OpenProcess(syscall.SYNCHRONIZE, false, uint32(expected))
	if err != nil {
		// 打不开基本就是已经不在了：宁可自行关停，也不留孤儿数据库。
		logging.Warnf("parent process %d is not openable (%v); shutting down", expected, err)
		RequestShutdown("parent-exited")
		return
	}
	go func() {
		defer syscall.CloseHandle(handle)
		_, _ = syscall.WaitForSingleObject(handle, syscall.INFINITE)
		logging.Infof("parent process %d exited; shutting down", expected)
		RequestShutdown("parent-exited")
	}()
}
