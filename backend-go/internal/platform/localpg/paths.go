package localpg

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"time"
)

func ResolveDataDir() (string, error) {
	if dir := os.Getenv("SYNTOPICA_DATA_DIR"); dir != "" {
		return filepath.Abs(dir)
	}
	if runtime.GOOS == "windows" {
		if dir := os.Getenv("LOCALAPPDATA"); dir != "" {
			return filepath.Abs(filepath.Join(dir, "Syntopica"))
		}
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Abs(filepath.Join(home, ".syntopica"))
}

func ResolveBinDir() (string, error) {
	dir := os.Getenv("SYNTOPICA_PG_BIN")
	if dir == "" {
		exe, err := os.Executable()
		if err != nil {
			return "", err
		}
		dir = filepath.Join(filepath.Dir(exe), "pgsql", "bin")
	}
	dir, err := filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	return dir, checkBinaries(dir)
}

func binary(dir, name string) string {
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	return filepath.Join(dir, name)
}

func checkBinaries(dir string) error {
	for _, name := range []string{"postgres", "initdb", "pg_ctl"} {
		path := binary(dir, name)
		info, err := os.Stat(path)
		if err != nil {
			return fmt.Errorf("PostgreSQL binary %q: %w", path, err)
		}
		if !info.Mode().IsRegular() || (runtime.GOOS != "windows" && info.Mode().Perm()&0o111 == 0) {
			return fmt.Errorf("PostgreSQL binary %q is not executable", path)
		}
	}
	return nil
}

func LogPath(dir string) string {
	return filepath.Join(dir, "logs", "sidecar-"+time.Now().Format("20060102")+".log")
}

func OpenLog(dir string) (*os.File, error) {
	path := LogPath(dir)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, fmt.Errorf("prepare sidecar log %q: %w", path, err)
	}
	//nolint:gosec // The daily log path is under the configured local data root.
	return os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
}
