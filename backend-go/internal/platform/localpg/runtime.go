package localpg

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	randv2 "math/rand/v2"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	StageInitDB   = "pg_initdb"
	StageStart    = "pg_start"
	StageDatabase = "pg_database"

	startTimeout = 30 * time.Second
	// 壳关窗后最多等 90s，其中给 fast 停库 12s，超时再用 immediate 兜底。
	fastTimeout      = 12 * time.Second
	immediateTimeout = 5 * time.Second
)

type Options struct {
	BinDir  string
	DataDir string // root containing pgdata, logs and pgpass
	DbName  string
	Logger  io.Writer // nil writes to the daily sidecar log
	OnStage func(string)
	// Extensions 在建库之后、业务连接之前启用（如 vector）。包内库没有服务器装法的
	// init 脚本，AutoMigrate 会先于「建扩展」的迁移用到 vector 类型，所以必须提前建好。
	Extensions []string
	managed    bool // Windows 默认开启，测试可以在 POSIX 上走同一条路径。
}

type Runtime struct {
	options  Options
	pgdata   string
	logPath  string
	log      io.Writer
	logFile  *os.File
	lock     *os.File
	password string
	port     int
	proc     *postmaster
	// owned 表示本次启动流程已确认 pgdata 里跑着的 postmaster 是自己拉起的（或经
	// PID 归属校验后接管的残留）。清理路径只对 owned 的库发 pg_ctl stop；拿不到锁、
	// 拒绝陌生 PID 这些情况即使 pg_ctl status 说在跑也不能动——那可能是另一个实例的库。
	owned    bool
	stopOnce sync.Once
	stopErr  error
}

type maintenanceConn interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
	Close(context.Context) error
}

type connectFunc func(context.Context, string) (maintenanceConn, error)

func Ensure(ctx context.Context, options Options) (*Runtime, error) {
	return ensure(ctx, options, func(ctx context.Context, dsn string) (maintenanceConn, error) {
		return pgx.Connect(ctx, dsn)
	})
}

func ensure(ctx context.Context, o Options, connect connectFunc) (_ *Runtime, result error) {
	var err error
	if o.DataDir == "" {
		o.DataDir, err = ResolveDataDir()
	} else {
		o.DataDir, err = filepath.Abs(o.DataDir)
	}
	if err != nil {
		return nil, fmt.Errorf("resolve PostgreSQL data root: %w", err)
	}
	o.managed = o.managed || runtime.GOOS == "windows"
	r := &Runtime{options: o, pgdata: filepath.Join(o.DataDir, "pgdata"), logPath: LogPath(o.DataDir), log: o.Logger}
	committed := false
	defer func() {
		if !committed {
			// Startup may have been canceled; cleanup must get its own deadline.
			cleanupErr := r.abort()
			if result != nil {
				result = redactSecrets(r.withLog(errors.Join(result, cleanupErr)), r.password)
			}
		}
	}()

	if o.BinDir == "" {
		r.options.BinDir, err = ResolveBinDir()
	} else {
		r.options.BinDir, err = filepath.Abs(o.BinDir)
		if err == nil {
			err = checkBinaries(r.options.BinDir)
		}
	}
	if err != nil {
		return nil, err
	}
	if r.options.DbName == "" {
		r.options.DbName = "syntopica"
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if r.log == nil {
		r.logFile, err = OpenLog(o.DataDir)
		if err != nil {
			return nil, err
		}
		r.log, r.logPath = r.logFile, r.logFile.Name()
	} else if f, ok := r.log.(*os.File); ok {
		r.logPath = f.Name()
	}
	r.log = &synchronizedWriter{dst: r.log}

	// Keep the lock through Stop, not just initdb: a second sidecar must not
	// mistake this sidecar's live postmaster for an orphan.
	if err := os.MkdirAll(o.DataDir, 0o700); err != nil {
		return nil, err
	}
	r.lock, err = os.OpenFile(filepath.Join(o.DataDir, "pg.lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	if err := lockFile(r.lock); err != nil {
		return nil, fmt.Errorf("lock PostgreSQL data root (another sidecar may be using it): %w", err)
	}

	if err := r.initialize(ctx); err != nil {
		return nil, err
	}
	r.stage(StageStart)
	if err := r.recoverPostmaster(ctx); err != nil {
		return nil, err
	}

	conn, err := r.start(ctx, connect)
	if err != nil {
		return nil, err
	}
	defer func() {
		closeCtx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		_ = conn.Close(closeCtx)
	}()
	r.stage(StageDatabase)
	dbCtx, cancel := context.WithTimeout(ctx, startTimeout)
	defer cancel()
	if err := createDatabase(dbCtx, conn, r.options.DbName); err != nil {
		return nil, err
	}
	if err := r.ensureExtensions(dbCtx, connect); err != nil {
		return nil, err
	}
	if err := r.checkAlive(); err != nil {
		return nil, err
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	committed = true
	return r, nil
}

// startManaged 用 pg_ctl 启动本地库（Windows 专用路径，见 start 的说明）。
func (r *Runtime) startManaged(ctx context.Context, connect connectFunc) (maintenanceConn, error) {
	logPath := filepath.Join(r.options.DataDir, "logs", "postgres.log")
	if err := os.MkdirAll(filepath.Dir(logPath), 0o700); err != nil {
		return nil, err
	}
	const firstPort, portCount = 49152, 65535 - 49152 + 1
	used := make(map[int]bool)
	var lastErr error
	for len(used) < 5 && ctx.Err() == nil {
		//nolint:gosec // Port choice is collision avoidance, not a source of secrets.
		port := firstPort + randv2.IntN(portCount)
		if used[port] {
			continue
		}
		used[port], r.port = true, port
		opts := fmt.Sprintf("-p %d -c listen_addresses=127.0.0.1", port)
		startErr := r.runDetached(ctx, "pg_ctl", "start", "-D", r.pgdata, "-l", logPath, "-w", "-t", "30", "-o", opts)
		adoptErr := r.adoptPostmaster()
		if startErr != nil {
			lastErr = errors.Join(fmt.Errorf("pg_ctl start on port %d: %w", port, startErr), adoptErr)
			if adoptErr != nil || ctx.Err() != nil || !portConflict(logPath) {
				break
			}
			if stopErr := r.stopManagedAttempt(); stopErr != nil {
				lastErr = errors.Join(lastErr, stopErr)
				break
			}
			continue
		}
		if adoptErr != nil {
			lastErr = adoptErr
			break
		}
		if !r.owned {
			lastErr = errors.New("pg_ctl start succeeded without an identifiable postmaster")
			break
		}
		conn, err := r.waitReadyManaged(ctx, connect)
		if err == nil {
			_, _ = fmt.Fprintf(r.log, "PostgreSQL ready on port %d (database %s)\n", port, r.options.DbName)
			return conn, nil
		}
		lastErr = errors.Join(fmt.Errorf("waiting for PostgreSQL readiness: %w", err), r.stopManagedAttempt())
		break
	}
	if err := ctx.Err(); err != nil && !errors.Is(lastErr, err) {
		lastErr = errors.Join(lastErr, fmt.Errorf("waiting for PostgreSQL readiness: %w", err))
	}
	return nil, fmt.Errorf("PostgreSQL failed to start (log: %s): %w", logPath, lastErr)
}

func (r *Runtime) adoptPostmaster() error {
	// 取消 pg_ctl 的等待不等于停库，PID 文件也可能晚一点才写好。数据根的锁还在手，
	// 且启动前已清掉旧 postmaster；只有 PID 存活、确认为本包二进制才认领。
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	tick := time.NewTicker(50 * time.Millisecond)
	defer tick.Stop()
	for {
		pid, err := r.readPID()
		if err == nil {
			alive, owned, identifyErr := identifiesPostgres(ctx, pid.pid, binary(r.options.BinDir, "postgres"))
			switch {
			case identifyErr != nil:
				err = fmt.Errorf("identify started postmaster PID %d: %w", pid.pid, identifyErr)
			case alive && !owned:
				err = fmt.Errorf("postmaster.pid points to unrelated live PID %d; refusing to stop it", pid.pid)
			case alive:
				r.owned = true
				return nil
			}
		} else if errors.Is(err, os.ErrNotExist) {
			err = nil
		}
		select {
		case <-ctx.Done():
			return err
		case <-tick.C:
		}
	}
}

func (r *Runtime) stopManagedAttempt() error {
	if !r.owned {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), immediateTimeout+time.Second)
	defer cancel()
	// 停不掉就保留归属，ensure 的失败清理会再试；不能带着活库换端口。
	if err := r.pgctl(ctx, "immediate", immediateTimeout); err != nil {
		return fmt.Errorf("pg_ctl immediate stop: %w", err)
	}
	if r.running(ctx) {
		return errors.New("postgres still running after pg_ctl immediate stop")
	}
	if err := ctx.Err(); err != nil {
		return fmt.Errorf("confirm pg_ctl immediate stop: %w", err)
	}
	r.owned = false
	return nil
}

// waitReadyManaged 轮询连接（pg_ctl -w 已等到 ready，这里再确认认证与库可达）。
func (r *Runtime) waitReadyManaged(ctx context.Context, connect connectFunc) (maintenanceConn, error) {
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	for {
		attempt, cancel := context.WithTimeout(ctx, time.Second)
		conn, err := connect(attempt, r.dsn("postgres"))
		cancel()
		if err == nil {
			return conn, nil
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-tick.C:
		}
	}
}

// portConflict 判断 pg_ctl 失败是否因为端口被占（只要日志尾部有绑定失败特征）。
func portConflict(logPath string) bool {
	data, err := os.ReadFile(logPath) //nolint:gosec // logPath is our own data dir, not user input.
	if err != nil {
		return false
	}
	tail := string(data)
	if len(tail) > 8192 {
		tail = tail[len(tail)-8192:]
	}
	for _, needle := range []string{"could not bind", "Address already in use", "address already in use", "could not create listen socket"} {
		if strings.Contains(tail, needle) {
			return true
		}
	}
	return false
}

// checkAlive：有子进程句柄时看句柄；Windows 由 pg_ctl 托管，用 status 判活。
func (r *Runtime) checkAlive() error {
	if r.proc != nil {
		return r.proc.check()
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if !r.running(ctx) {
		return errors.New("postgres is not running")
	}
	return nil
}

// running 用 pg_ctl status 判活（0=运行，3=未运行）。
func (r *Runtime) running(ctx context.Context) bool {
	return r.runTool(ctx, "pg_ctl", "status", "-D", r.pgdata) == nil
}

func (r *Runtime) stage(stage string) {
	if r.options.OnStage != nil {
		r.options.OnStage(stage)
	}
}

func (r *Runtime) withLog(err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%w (PostgreSQL log: %s)", err, r.logPath)
}

func (r *Runtime) initialize(ctx context.Context) error {
	_, err := os.Stat(filepath.Join(r.pgdata, "PG_VERSION"))
	initialized := err == nil
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("inspect PG_VERSION: %w", err)
	}
	if !initialized {
		r.stage(StageInitDB)
	}
	pwfile := filepath.Join(r.options.DataDir, "pgpass")
	r.password, err = passwordFile(pwfile, initialized)
	if err != nil {
		return fmt.Errorf("read or create PostgreSQL password file: %w", err)
	}
	if initialized {
		return nil
	}
	if err := r.runTool(ctx, "initdb", "-D", r.pgdata, "--encoding=UTF8", "--locale=C",
		"--username=postgres", "--auth=scram-sha-256", "--pwfile="+pwfile); err != nil {
		return fmt.Errorf("initdb failed: %w", err)
	}
	if _, err := os.Stat(filepath.Join(r.pgdata, "PG_VERSION")); err != nil {
		return fmt.Errorf("initdb completed without PG_VERSION: %w", err)
	}
	return nil
}

func passwordFile(path string, initialized bool) (string, error) {
	info, err := os.Lstat(path)
	switch {
	case err == nil:
		if !info.Mode().IsRegular() {
			return "", fmt.Errorf("not a regular file: %s", path)
		}
		if err := protectPrivate(path); err != nil {
			return "", err
		}
		//nolint:gosec // A fixed pgpass path under the locked data root; regular file checked above.
		p, err := os.ReadFile(path)
		if err != nil {
			return "", err
		}
		value := strings.TrimSuffix(string(p), "\n")
		if len(value) != 64 {
			return "", fmt.Errorf("invalid PostgreSQL password file")
		}
		if _, err := hex.DecodeString(value); err != nil {
			return "", fmt.Errorf("invalid PostgreSQL password file")
		}
		return value, nil
	case !errors.Is(err, os.ErrNotExist) || initialized:
		return "", err
	}

	var secret [32]byte
	if _, err := rand.Read(secret[:]); err != nil {
		return "", err
	}
	value := hex.EncodeToString(secret[:])
	f, err := os.CreateTemp(filepath.Dir(path), ".pgpass-*")
	if err != nil {
		return "", err
	}
	defer func() { _ = os.Remove(f.Name()) }()
	if err := protectPrivate(f.Name()); err != nil {
		_ = f.Close()
		return "", err
	}
	_, writeErr := f.WriteString(value + "\n")
	if err := errors.Join(writeErr, f.Sync(), f.Close()); err != nil {
		return "", err
	}
	return value, os.Rename(f.Name(), path)
}

type pidFile struct {
	pid   int
	ready bool
}

func (r *Runtime) readPID() (pidFile, error) {
	b, err := os.ReadFile(filepath.Join(r.pgdata, "postmaster.pid"))
	if err != nil {
		return pidFile{}, err
	}
	lines := strings.Split(string(b), "\n")
	pid, err := strconv.Atoi(strings.TrimSpace(lines[0]))
	if err != nil || pid <= 0 || pid > math.MaxInt32 {
		return pidFile{}, fmt.Errorf("invalid postmaster.pid; retained for inspection")
	}
	return pidFile{pid: pid, ready: len(lines) >= 8 && strings.TrimSpace(lines[7]) == "ready"}, nil
}

func (r *Runtime) recoverPostmaster(ctx context.Context) error {
	pid, err := r.readPID()
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	alive, owned, err := identifiesPostgres(ctx, pid.pid, binary(r.options.BinDir, "postgres"))
	if err != nil {
		return fmt.Errorf("identify postmaster PID %d: %w", pid.pid, err)
	}
	if !alive {
		return os.Remove(filepath.Join(r.pgdata, "postmaster.pid"))
	}
	if !owned {
		return fmt.Errorf("postmaster.pid points to unrelated live PID %d; refusing to stop or remove it", pid.pid)
	}
	// 已校验归属：这是本包二进制的残留 postmaster，可以接管并停止。
	r.owned = true
	if err := r.pgctl(ctx, "immediate", immediateTimeout); err != nil {
		return fmt.Errorf("stop orphaned postmaster PID %d: %w", pid.pid, err)
	}
	r.owned = false
	return nil
}

func (r *Runtime) DSN() string { return r.dsn(r.options.DbName) }

func (r *Runtime) dsn(db string) string {
	u := url.URL{
		Scheme:   "postgres",
		Host:     net.JoinHostPort("127.0.0.1", strconv.Itoa(r.port)),
		User:     url.UserPassword("postgres", r.password),
		Path:     "/" + db,
		RawQuery: "sslmode=disable&connect_timeout=5&TimeZone=Asia%2FShanghai",
	}
	return u.String()
}

func createDatabase(ctx context.Context, conn maintenanceConn, name string) error {
	// CREATE DATABASE cannot run within a transaction.
	_, err := conn.Exec(ctx, "CREATE DATABASE "+pgx.Identifier{name}.Sanitize())
	var pgErr *pgconn.PgError
	switch {
	case err == nil, errors.As(err, &pgErr) && pgErr.Code == "42P04":
		return nil
	case ctx.Err() != nil:
		return ctx.Err()
	case pgErr != nil:
		return fmt.Errorf("CREATE DATABASE failed (SQLSTATE %s)", pgErr.Code)
	default:
		// Driver errors can embed connection information.
		return fmt.Errorf("CREATE DATABASE failed")
	}
}

// ensureExtensions 逐个在业务库上 CREATE EXTENSION IF NOT EXISTS。错误只暴露扩展名与
// SQLSTATE（驱动错误可能带连接串，不外抛）。
func (r *Runtime) ensureExtensions(ctx context.Context, connect connectFunc) error {
	for _, ext := range r.options.Extensions {
		conn, err := connect(ctx, r.dsn(r.options.DbName))
		if err != nil {
			return fmt.Errorf("connect to enable extension %s: %w", ext, err)
		}
		_, execErr := conn.Exec(ctx, "CREATE EXTENSION IF NOT EXISTS "+pgx.Identifier{ext}.Sanitize())
		closeCtx, cancel := context.WithTimeout(context.Background(), time.Second)
		closeErr := conn.Close(closeCtx)
		cancel()
		if execErr != nil {
			var pgErr *pgconn.PgError
			if errors.As(execErr, &pgErr) {
				return fmt.Errorf("enable extension %s (SQLSTATE %s): check %s/share/extension", ext, pgErr.Code, r.options.BinDir)
			}
			return fmt.Errorf("enable extension %s failed", ext)
		}
		if closeErr != nil {
			return fmt.Errorf("close extension connection: %w", closeErr)
		}
	}
	return nil
}

func (r *Runtime) start(ctx context.Context, connect connectFunc) (maintenanceConn, error) {
	ctx, cancel := context.WithTimeout(ctx, startTimeout)
	defer cancel()

	// Windows 上不能直接 exec postgres：管理员令牌会被 PostgreSQL 拒绝
	// （"Execution of PostgreSQL by a user with administrative permissions is not permitted"）。
	// pg_ctl 会用受限令牌拉起服务端，普通账户与「以管理员身份运行」都能起。
	if r.options.managed {
		return r.startManaged(ctx, connect)
	}

	socket := filepath.Join(r.options.DataDir, "run")
	if err := os.MkdirAll(socket, 0o700); err != nil {
		return nil, err
	}
	args := []string{"-D", r.pgdata, "-c", "listen_addresses=127.0.0.1", "-c", "unix_socket_directories=" + socket}
	const firstPort, portCount = 49152, 65535 - 49152 + 1
	used := make(map[int]bool)
	var lastErr error
	for len(used) < 5 && ctx.Err() == nil {
		//nolint:gosec // Port choice is collision avoidance, not a source of secrets.
		port := firstPort + randv2.IntN(portCount)
		if used[port] {
			continue
		}
		used[port], r.port = true, port
		proc, err := r.launch(append(args, "-p", strconv.Itoa(port)))
		if err != nil {
			return nil, fmt.Errorf("launch postgres: %w", err)
		}
		r.proc = proc
		conn, err := r.waitReady(ctx, connect)
		if err == nil {
			_, _ = fmt.Fprintf(r.log, "PostgreSQL ready on port %d (database %s)\n", port, r.options.DbName)
			return conn, nil
		}
		lastErr = err
		if proc.check() == nil {
			break // the shared deadline elapsed; abort reaps this attempt
		}
	}
	if err := ctx.Err(); err != nil {
		return nil, fmt.Errorf("waiting for PostgreSQL readiness: %w", err)
	}
	return nil, fmt.Errorf("PostgreSQL failed on %d candidate ports: %w", len(used), lastErr)
}

func (r *Runtime) waitReady(ctx context.Context, connect connectFunc) (maintenanceConn, error) {
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	for {
		if err := r.proc.check(); err != nil {
			return nil, err
		}
		// Do not probe a port owned by an unrelated server before this child has bound it.
		if pid, err := r.readPID(); err == nil && pid.pid == r.proc.cmd.Process.Pid && pid.ready {
			attempt, cancel := context.WithTimeout(ctx, 250*time.Millisecond)
			conn, err := connect(attempt, r.dsn("postgres"))
			cancel()
			if err == nil {
				if err := r.proc.check(); err != nil {
					_ = conn.Close(ctx)
					return nil, err
				}
				return conn, nil
			}
		}
		select {
		case <-r.proc.done:
			return nil, r.proc.check()
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-tick.C:
		}
	}
}
