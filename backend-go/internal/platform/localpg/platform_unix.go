//go:build unix

package localpg

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"golang.org/x/sys/unix"
)

func protectPrivate(path string) error { return os.Chmod(path, 0o600) }

func lockFile(f *os.File) error {
	//nolint:gosec // Fd is a native Unix descriptor.
	return unix.Flock(int(f.Fd()), unix.LOCK_EX|unix.LOCK_NB)
}

func identifiesPostgres(ctx context.Context, pid int, expected string) (alive, owned bool, err error) {
	switch err := unix.Kill(pid, 0); {
	case errors.Is(err, unix.ESRCH):
		return false, false, nil
	case err != nil:
		return true, false, err
	}
	if runtime.GOOS != "linux" {
		ctx, cancel := context.WithTimeout(ctx, time.Second)
		defer cancel()
		//nolint:gosec // The executable and flags are fixed; the PID is numeric.
		output, err := exec.CommandContext(ctx, "/bin/ps", "-p", strconv.Itoa(pid), "-o", "comm=").Output()
		if err != nil {
			return true, false, fmt.Errorf("identify postgres process: %w", err)
		}
		path := strings.TrimSpace(string(output))
		return true, filepath.IsAbs(path) && sameExecutable(path, expected), nil
	}
	exe := filepath.Join("/proc", strconv.Itoa(pid), "exe")
	path, err := os.Readlink(exe)
	if err != nil {
		if errors.Is(unix.Kill(pid, 0), unix.ESRCH) {
			return false, false, nil
		}
		return true, false, err
	}
	// A bundle may have been replaced since the orphan was started.
	owned = sameExecutable(exe, expected) || sameExecutable(strings.TrimSuffix(path, " (deleted)"), expected)
	return true, owned, nil
}

func sameExecutable(path, expected string) bool {
	if path == expected {
		return true
	}
	a, errA := os.Stat(path)
	b, errB := os.Stat(expected)
	return errA == nil && errB == nil && os.SameFile(a, b)
}
