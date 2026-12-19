//go:build !windows

package app

// WatchParentProcess 在非 Windows 上是空实现：Unix 的父进程号会随父进程退出被 init
// 接管而变化，WatchParent 比较 getppid() 已经足够；Windows 不提供这个语义，见
// parentwatch_windows.go。
func WatchParentProcess(int) {}
