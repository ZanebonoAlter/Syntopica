package localpg

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/require"
)

const fakeInitDB = `#!/bin/sh
set -eu
test "$3 $4 $5 $6" = '--encoding=UTF8 --locale=C --username=postgres --auth=scram-sha-256'
test -s "${7#--pwfile=}"
mkdir -p "$2"
printf '18\n' > "$2/PG_VERSION"
echo initialized >> "$2/../initdb.calls"
`

const fakePostgres = `#!/bin/sh
set -eu
root="$2/.."
data="$2"
shift 2
while [ "$1" != '-p' ]; do shift 2; done
port="$2"
printf '%s\n' "$port" >> "$root/ports"
if [ -e "$root/retry" ]; then
  rm "$root/retry"
  echo 'could not bind IPv4 address'
  exit 1
fi
printf '%s\n%s\n0\n%s\n\n127.0.0.1\n\nready\n' "$$" "$data" "$port" > "$data/postmaster.pid"
exec sleep 300
`

const fakePGCtl = `#!/bin/sh
set -eu
printf '%s\n' "$5" >> "$3/../stop.modes"
if [ "$5" = fast ] && [ -e "$3/../fast-fails" ]; then exit 1; fi
kill "$(head -n 1 "$3/postmaster.pid")"
rm "$3/postmaster.pid"
`

// 后台 shell 等待并回收假 postgres，免得它变成僵尸进程、kill -0 还说它活着。
const fakeManagedPGCtl = `#!/bin/sh
set -eu
data="$3"
root="$data/.."
pidfile="$data/postmaster.pid"
case "$1" in
  start)
    test ! -e "$pidfile"
    (
      "$(dirname "$0")/postgres" 300 &
      child=$!
      printf '%s\n' "$child" >> "$root/started.pids"
      printf '%s\n' "$child" > "$pidfile.tmp"
      mv "$pidfile.tmp" "$pidfile"
      wait "$child"
    ) </dev/null >/dev/null 2>&1 &
    while [ ! -s "$pidfile" ]; do sleep 0.02; done
    if [ -e "$root/start-waits" ]; then exec sleep 30; fi
    if [ -e "$root/managed-retry" ]; then
      rm "$root/managed-retry"
      echo 'could not bind IPv4 address' > "$5"
      exit 1
    fi
    ;;
  status) test -s "$pidfile" && kill -0 "$(head -n 1 "$pidfile")" ;;
  stop)
    printf '%s\n' "$5" >> "$root/stop.modes"
    if [ -e "$root/stop-fails-once" ]; then rm "$root/stop-fails-once"; exit 1; fi
    child="$(head -n 1 "$pidfile")"
    kill "$child"
    while kill -0 "$child" 2>/dev/null; do sleep 0.02; done
    rm "$pidfile"
    ;;
esac
`

func fakeOptions(t *testing.T) Options {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("fake PostgreSQL tools require POSIX scripts")
	}
	o := Options{BinDir: t.TempDir(), DataDir: t.TempDir()}
	writeFake(t, o, "initdb", fakeInitDB)
	writeFake(t, o, "postgres", fakePostgres)
	writeFake(t, o, "pg_ctl", fakePGCtl)
	return o
}

func writeFake(t *testing.T, o Options, name, script string) {
	t.Helper()
	require.NoError(t, os.WriteFile(filepath.Join(o.BinDir, name), []byte(script), 0o700))
}

func linkSleepAsPostgres(t *testing.T, o Options) string {
	t.Helper()
	sleep, err := exec.LookPath("sleep")
	require.NoError(t, err)
	postgres := filepath.Join(o.BinDir, "postgres")
	require.NoError(t, os.Remove(postgres))
	require.NoError(t, os.Symlink(sleep, postgres))
	return postgres
}

func fakeManagedOptions(t *testing.T) Options {
	t.Helper()
	o := fakeOptions(t)
	o.managed = true
	postgres := linkSleepAsPostgres(t, o)
	writeFake(t, o, "pg_ctl", fakeManagedPGCtl)
	t.Cleanup(func() {
		b, _ := os.ReadFile(filepath.Join(o.DataDir, "started.pids"))
		for _, s := range strings.Fields(string(b)) {
			pid, err := strconv.Atoi(s)
			if err != nil || pid <= 0 {
				continue
			}
			if alive, owned, _ := identifiesPostgres(context.Background(), pid, postgres); alive && owned {
				if p, err := os.FindProcess(pid); err == nil {
					_ = p.Kill()
					_ = p.Release()
				}
			}
		}
	})
	return o
}

func readText(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	require.NoError(t, err)
	return string(b)
}

func markFile(t *testing.T, path string) {
	t.Helper()
	require.NoError(t, os.WriteFile(path, nil, 0o600))
}

type fakeDB struct {
	err  error
	sqls []string
}

func (f *fakeDB) Exec(_ context.Context, sql string, _ ...any) (pgconn.CommandTag, error) {
	f.sqls = append(f.sqls, sql)
	// err 只模拟 CREATE DATABASE 的失败（42P04 = 库已存在）；建扩展要能照常通过。
	if f.err != nil && strings.HasPrefix(sql, "CREATE DATABASE") {
		return pgconn.CommandTag{}, f.err
	}
	return pgconn.CommandTag{}, nil
}
func (*fakeDB) Close(context.Context) error { return nil }

func TestEnsureInitializesRetriesAndReuses(t *testing.T) {
	o := fakeOptions(t)
	markFile(t, filepath.Join(o.DataDir, "retry"))
	markFile(t, filepath.Join(o.DataDir, "fast-fails"))
	var stages []string
	o.OnStage = func(stage string) { stages = append(stages, stage) }
	o.Extensions = []string{"vector"}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var probes []string
	db := &fakeDB{}
	connect := func(_ context.Context, dsn string) (maintenanceConn, error) {
		probes = append(probes, dsn)
		return db, nil
	}
	pg, err := ensure(ctx, o, connect)
	require.NoError(t, err)
	t.Cleanup(func() { _ = pg.Stop(context.Background()) })
	require.Equal(t, []string{StageInitDB, StageStart, StageDatabase}, stages)
	require.Contains(t, db.sqls, `CREATE DATABASE "syntopica"`)
	require.Contains(t, db.sqls, `CREATE EXTENSION IF NOT EXISTS "vector"`)

	ports := strings.Fields(readText(t, filepath.Join(o.DataDir, "ports")))
	require.Len(t, ports, 2)
	require.NotEqual(t, ports[0], ports[1])
	for _, p := range ports {
		port, err := strconv.Atoi(p)
		require.NoError(t, err)
		require.GreaterOrEqual(t, port, 49152)
		require.LessOrEqual(t, port, 65535)
	}
	require.Len(t, probes, 2, "one maintenance probe after binding + one to enable extensions")
	adminDSN, err := url.Parse(probes[0])
	require.NoError(t, err)
	require.Equal(t, ports[1], adminDSN.Port())
	require.Equal(t, "127.0.0.1", adminDSN.Hostname())
	require.Equal(t, "/postgres", adminDSN.Path)
	extDSN, err := url.Parse(probes[1])
	require.NoError(t, err)
	require.Equal(t, ports[1], extDSN.Port())
	require.Equal(t, "/syntopica", extDSN.Path)
	pwfile := filepath.Join(o.DataDir, "pgpass")
	storedPassword := readText(t, pwfile)
	dsn, err := url.Parse(pg.DSN())
	require.NoError(t, err)
	require.Equal(t, "/syntopica", dsn.Path)
	pw, _ := dsn.User.Password()
	require.Equal(t, strings.TrimSpace(storedPassword), pw)
	info, err := os.Stat(pwfile)
	require.NoError(t, err)
	require.Equal(t, os.FileMode(0o600), info.Mode().Perm())
	_, err = ensure(ctx, o, connect)
	require.ErrorContains(t, err, "another sidecar")
	require.NoError(t, pg.Stop(ctx))
	require.NoError(t, pg.Stop(ctx))
	require.Equal(t, "fast\nimmediate\n", readText(t, filepath.Join(o.DataDir, "stop.modes")))

	stages = nil
	db.err = &pgconn.PgError{Code: "42P04"}
	pg2, err := ensure(ctx, o, connect)
	require.NoError(t, err)
	t.Cleanup(func() { _ = pg2.Stop(context.Background()) })
	require.Equal(t, []string{StageStart, StageDatabase}, stages)
	require.Equal(t, "initialized\n", readText(t, filepath.Join(o.DataDir, "initdb.calls")))
	require.Equal(t, storedPassword, readText(t, pwfile))
	require.NoError(t, pg2.Stop(ctx))
}

func TestEnsureReportsLogAndRedactsSecrets(t *testing.T) {
	o := fakeOptions(t)
	writeFake(t, o, "initdb", `#!/bin/sh
set -eu
p="$(cat "${7#--pwfile=}")"
printf 'init diagnostic %s postgres://postgres:%s@localhost:49152/postgres\n' "$p" "$p"
exit 1
`)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, err := Ensure(ctx, o)
	require.ErrorContains(t, err, "initdb failed")
	require.ErrorContains(t, err, LogPath(o.DataDir))
	pw := strings.TrimSpace(readText(t, filepath.Join(o.DataDir, "pgpass")))
	require.NotContains(t, err.Error(), pw)
	log := readText(t, LogPath(o.DataDir))
	require.Contains(t, log, "init diagnostic [redacted password] [redacted DSN]")
	require.NotContains(t, log, pw)
}

func TestRecoverPostmasterPID(t *testing.T) {
	o := fakeOptions(t)
	r := &Runtime{options: o, pgdata: filepath.Join(o.DataDir, "pgdata"), log: io.Discard}
	require.NoError(t, os.Mkdir(r.pgdata, 0o700))
	pidFile := filepath.Join(r.pgdata, "postmaster.pid")
	writePID := func(pid int) {
		t.Helper()
		require.NoError(t, os.WriteFile(pidFile, []byte(fmt.Sprintf("%d\n", pid)), 0o600))
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	dead := exec.CommandContext(ctx, "/bin/sh", "-c", "exit 0")
	require.NoError(t, dead.Run())
	writePID(dead.Process.Pid)
	require.NoError(t, r.recoverPostmaster(ctx))
	require.NoFileExists(t, pidFile)

	writePID(os.Getpid())
	require.ErrorContains(t, r.recoverPostmaster(ctx), "unrelated live PID")
	require.FileExists(t, pidFile)

	live := exec.CommandContext(ctx, linkSleepAsPostgres(t, o), "300")
	require.NoError(t, live.Start())
	defer func() { _ = live.Process.Kill(); _ = live.Wait() }()
	writePID(live.Process.Pid)
	require.NoError(t, r.recoverPostmaster(ctx))
	require.NoFileExists(t, pidFile)
	require.Equal(t, "immediate\n", readText(t, filepath.Join(o.DataDir, "stop.modes")))
}

// R-26：清理只停本次启动流程确认过归属的库。拿不到数据根锁，或 pgdata 里的 PID 不是本包的
// postmaster，即使 pg_ctl status 说在跑也不能发 stop——那可能是另一个实例正在用的库。
// 用无子进程句柄的 Runtime 走 stopManaged（Windows 同路径），单测在 POSIX 上直接验证判定。
func TestAbortOnlyStopsOwnedPostmaster(t *testing.T) {
	newManaged := func(t *testing.T) *Runtime {
		t.Helper()
		o := fakeOptions(t)
		// 伪造真实行为：status 成功=在跑；收到 stop 后记下模式并把 status 翻成"已停"
		// （status -D <dir> 与 stop -D <dir> -m <mode> … 的目录都在 $3；stop 的模式在 $5）
		writeFake(t, o, "pg_ctl", `#!/bin/sh
set -eu
case "$1" in
  status) test ! -e "$(dirname "$3")/stopped" ;;
  stop) printf '%s\n' "$5" >> "$(dirname "$3")/stop.modes"; touch "$(dirname "$3")/stopped" ;;
esac
`)
		r := &Runtime{options: o, pgdata: filepath.Join(o.DataDir, "pgdata"), log: io.Discard}
		require.NoError(t, os.Mkdir(r.pgdata, 0o700))
		return r
	}

	t.Run("not owned: lock conflict or unrelated PID", func(t *testing.T) {
		r := newManaged(t)
		require.False(t, r.owned)
		require.NoError(t, r.abort())
		require.NoFileExists(t, filepath.Join(r.options.DataDir, "stop.modes"), "未归属的库不得发 pg_ctl stop")
	})

	t.Run("owned: abort stops it", func(t *testing.T) {
		r := newManaged(t)
		r.owned = true
		require.NoError(t, r.abort())
		require.Equal(t, "immediate\n", readText(t, filepath.Join(r.options.DataDir, "stop.modes")))
	})

	t.Run("recoverPostmaster refuses unrelated PID without taking ownership", func(t *testing.T) {
		r := newManaged(t)
		require.NoError(t, os.WriteFile(filepath.Join(r.pgdata, "postmaster.pid"), []byte(fmt.Sprintf("%d\n", os.Getpid())), 0o600))
		require.ErrorContains(t, r.recoverPostmaster(context.Background()), "unrelated live PID")
		require.False(t, r.owned, "拒绝陌生 PID 不得取得归属")
		require.NoError(t, r.abort())
		require.NoFileExists(t, filepath.Join(r.options.DataDir, "stop.modes"))
	})
}

func requireManagedStopped(t *testing.T, o Options, wantStarts int, wantModes string) {
	t.Helper()
	require.Equal(t, wantModes, readText(t, filepath.Join(o.DataDir, "stop.modes")))
	require.NoFileExists(t, filepath.Join(o.DataDir, "pgdata", "postmaster.pid"))
	pids := strings.Fields(readText(t, filepath.Join(o.DataDir, "started.pids")))
	require.Len(t, pids, wantStarts)
	for _, s := range pids {
		pid, err := strconv.Atoi(s)
		require.NoError(t, err)
		alive, _, err := identifiesPostgres(context.Background(), pid, filepath.Join(o.BinDir, "postgres"))
		require.NoError(t, err)
		require.False(t, alive, "假 postgres PID %d 仍在运行", pid)
	}
}

func TestManagedStartCanceledWhilePGCtlWaits(t *testing.T) {
	o := fakeManagedOptions(t)
	markFile(t, filepath.Join(o.DataDir, "start-waits"))
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	done := make(chan struct{})
	var startErr error
	go func() {
		defer close(done)
		_, startErr = ensure(ctx, o, func(context.Context, string) (maintenanceConn, error) {
			return nil, errors.New("还在等 pg_ctl start，不该连库")
		})
	}()
	defer func() { cancel(); <-done }()

	require.Eventually(t, func() bool {
		_, err := os.Stat(filepath.Join(o.DataDir, "pgdata", "postmaster.pid"))
		return err == nil
	}, 8*time.Second, 20*time.Millisecond)
	cancel()
	<-done
	require.ErrorIs(t, startErr, context.Canceled)
	require.ErrorContains(t, startErr, "pg_ctl start")
	requireManagedStopped(t, o, 1, "immediate\n")
}

func TestManagedReadinessFailureRetriesImmediateStop(t *testing.T) {
	o := fakeManagedOptions(t)
	markFile(t, filepath.Join(o.DataDir, "stop-fails-once"))
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_, err := ensure(ctx, o, func(context.Context, string) (maintenanceConn, error) {
		return nil, errors.New("假 postgres 不接受连接")
	})
	require.ErrorIs(t, err, context.DeadlineExceeded)
	require.ErrorContains(t, err, "waiting for PostgreSQL readiness")
	require.ErrorContains(t, err, "pg_ctl immediate stop: exit status 1")
	requireManagedStopped(t, o, 1, "immediate\nimmediate\n")
}

func TestManagedPortRetryStopsAdoptedPostmasterFirst(t *testing.T) {
	o := fakeManagedOptions(t)
	markFile(t, filepath.Join(o.DataDir, "managed-retry"))
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	pg, err := ensure(ctx, o, func(context.Context, string) (maintenanceConn, error) {
		return &fakeDB{}, nil
	})
	require.NoError(t, err)
	require.NoError(t, pg.Stop(ctx))
	requireManagedStopped(t, o, 2, "immediate\nfast\n")
}

// R-32：驱动错误若夹带 DSN 或口令，对外返回的错误（也就是 main.go 会写进日志、壳可能展示的那条）
// 必须已打码，且仍能按文本定位到失败步骤。
func TestEnsureRedactsSecretsInReturnedError(t *testing.T) {
	o := fakeOptions(t)
	o.Extensions = []string{"vector"}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	db := &fakeDB{}
	connect := func(_ context.Context, dsn string) (maintenanceConn, error) {
		u, err := url.Parse(dsn)
		if err == nil && u.Path == "/syntopica" {
			return nil, fmt.Errorf("chatty driver: connect to %s failed", dsn)
		}
		return db, nil
	}
	_, err := ensure(ctx, o, connect)
	require.ErrorContains(t, err, "connect to enable extension vector")
	require.ErrorContains(t, err, "chatty driver: connect to [redacted DSN] failed")
	require.NotContains(t, err.Error(), "postgres://")
	pw := strings.TrimSpace(readText(t, filepath.Join(o.DataDir, "pgpass")))
	require.NotEmpty(t, pw)
	require.NotContains(t, err.Error(), pw)
}

func TestCreateDatabaseErrorDoesNotLeakDriverText(t *testing.T) {
	db := &fakeDB{err: &pgconn.PgError{Code: "XX000", Message: "top secret DSN"}}
	err := createDatabase(context.Background(), db, "syntopica")
	require.ErrorContains(t, err, "XX000")
	require.NotContains(t, err.Error(), "top secret DSN")
}
