package localpg

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

type postmaster struct {
	cmd  *exec.Cmd
	done chan struct{}
	err  error
}

func (p *postmaster) check() error {
	select {
	case <-p.done:
		if p.err != nil {
			return fmt.Errorf("postgres exited: %w", p.err)
		}
		return fmt.Errorf("postgres exited")
	default:
		return nil
	}
}

func (r *Runtime) launch(args []string) (*postmaster, error) {
	//nolint:gosec // binary and arguments come from the resolved desktop bundle and local runtime options.
	cmd := exec.Command(binary(r.options.BinDir, "postgres"), args...)
	out := r.commandLog(cmd)
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	p := &postmaster{cmd: cmd, done: make(chan struct{})}
	go func() {
		defer close(p.done)
		p.err = cmd.Wait()
		out.flush()
	}()
	return p, nil
}

func (r *Runtime) runTool(ctx context.Context, name string, args ...string) error {
	//nolint:gosec // binary and arguments come from the resolved desktop bundle and local runtime options.
	cmd := exec.CommandContext(ctx, binary(r.options.BinDir, name), args...)
	out := r.commandLog(cmd)
	err := cmd.Run()
	out.flush()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return err
}

// runDetached 用于会留下常驻子进程的命令（pg_ctl start）。输出不接管道：postmaster
// 会继承写端，管道永远等不到 EOF，exec 会误报 "WaitDelay expired before I/O complete"，
// 哪怕 pg_ctl 已经成功。服务端输出由 pg_ctl -l 落到 postgres.log。
func (r *Runtime) runDetached(ctx context.Context, name string, args ...string) error {
	//nolint:gosec // binary and arguments come from the resolved desktop bundle and local runtime options.
	cmd := exec.CommandContext(ctx, binary(r.options.BinDir, name), args...)
	cmd.Stdout, cmd.Stderr = nil, nil
	err := cmd.Run()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return err
}

func (r *Runtime) commandLog(cmd *exec.Cmd) *commandLog {
	out := &commandLog{dst: r.log, password: []byte(r.password)}
	cmd.Stdout, cmd.Stderr = out, out
	// A grandchild can still hold the pipe open after the command exits.
	cmd.WaitDelay = time.Second
	return out
}

func (r *Runtime) pgctl(ctx context.Context, mode string, timeout time.Duration) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	return r.runTool(ctx, "pg_ctl", "stop", "-D", r.pgdata, "-m", mode, "-w", "-t", strconv.Itoa(int(timeout.Seconds())))
}

func (r *Runtime) stopChild(ctx context.Context, graceful bool) error {
	if r.proc == nil {
		// Windows：服务端由 pg_ctl 拉起（受限令牌），没有子进程句柄，只能用 pg_ctl 停。
		return r.stopManaged(ctx, graceful)
	}
	if r.proc.check() != nil {
		return nil
	}
	var stopErr error
	pid, err := r.readPID()
	if err == nil && pid.pid == r.proc.cmd.Process.Pid {
		if graceful {
			stopErr = r.pgctl(ctx, "fast", fastTimeout)
			if stopErr == nil && waitChild(ctx, r.proc, time.Second) {
				return nil
			}
			_, _ = fmt.Fprintln(r.log, "PostgreSQL fast stop did not complete; trying immediate stop")
		}
		if r.proc.check() != nil {
			return nil
		}
		stopErr = r.pgctl(ctx, "immediate", immediateTimeout)
		if stopErr == nil && waitChild(ctx, r.proc, time.Second) {
			return nil
		}
	}

	// A startup canceled before the PID file exists cannot use pg_ctl.
	// Kill only our own child handle, never a PID obtained from the file.
	err = r.proc.cmd.Process.Kill()
	if errors.Is(err, os.ErrProcessDone) {
		err = nil
	}
	if !waitChild(context.Background(), r.proc, 2*time.Second) {
		return errors.Join(stopErr, err, fmt.Errorf("postgres did not exit after termination"))
	}
	if graceful && stopErr != nil {
		return fmt.Errorf("pg_ctl stop failed; postgres was terminated: %w", stopErr)
	}
	return err
}

// stopManaged 在没有子进程句柄时（Windows）用 pg_ctl 停库；不在运行就当作成功。
// 只对本次启动流程确认过归属的库执行（见 Runtime.owned）：拿不到锁、拒绝陌生 PID 这些路径
// 即使 pg_ctl status 说在跑也不能动，那可能是另一个实例正在用的库。
func (r *Runtime) stopManaged(ctx context.Context, graceful bool) error {
	if !r.owned {
		return nil
	}
	if !r.running(ctx) {
		return nil
	}
	var stopErr error
	if graceful {
		stopErr = r.pgctl(ctx, "fast", fastTimeout)
		if stopErr == nil {
			return nil
		}
		_, _ = fmt.Fprintln(r.log, "PostgreSQL fast stop did not complete; trying immediate stop")
	}
	stopErr = errors.Join(stopErr, r.pgctl(ctx, "immediate", immediateTimeout))
	if !r.running(ctx) {
		return nil
	}
	if stopErr == nil {
		stopErr = errors.New("postgres still running after pg_ctl stop")
	}
	return stopErr
}

func waitChild(ctx context.Context, p *postmaster, timeout time.Duration) bool {
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-p.done:
		return true
	case <-ctx.Done():
	case <-timer.C:
	}
	return p.check() != nil
}

func (r *Runtime) release() error {
	var err error
	if r.lock != nil {
		err = r.lock.Close()
	}
	if r.logFile != nil {
		err = errors.Join(err, r.logFile.Close())
	}
	return err
}

func (r *Runtime) abort() error {
	return errors.Join(r.stopChild(context.Background(), false), r.release())
}

// Stop stops PostgreSQL and releases the data root. The caller closes its
// connection pool first. Repeated calls return the first result.
func (r *Runtime) Stop(ctx context.Context) error {
	r.stopOnce.Do(func() {
		r.stopErr = r.withLog(errors.Join(r.stopChild(ctx, true), r.release()))
	})
	return r.stopErr
}

type synchronizedWriter struct {
	mu  sync.Mutex
	dst io.Writer
}

func (w *synchronizedWriter) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.dst.Write(p)
}

var postgresURL = regexp.MustCompile(`postgres(?:ql)?://[^[:space:]]+`)

type commandLog struct {
	dst      io.Writer
	password []byte
	line     []byte
	dropped  bool
}

func (w *commandLog) Write(p []byte) (int, error) {
	n := len(p)
	for len(p) != 0 {
		i := bytes.IndexByte(p, '\n')
		end := i + 1
		if i < 0 {
			end = len(p)
		}
		if len(w.line)+end > 64<<10 {
			w.dropped = true
		}
		if !w.dropped {
			w.line = append(w.line, p[:end]...)
		}
		if i >= 0 {
			w.flush()
		}
		p = p[end:]
	}
	return n, nil
}

// redactSecrets 把错误文本里夹带的口令与 PostgreSQL URL 打码后再对外返回：这是调用方
// （main.go 会把错误写进日志、壳会显示到失败页）之前的最后一道闸。工具输出另由
// commandLog 逐行打码；驱动的连接错误按设计不含口令，这里兜住「万一」。
func redactSecrets(err error, password string) error {
	if err == nil {
		return nil
	}
	text := postgresURL.ReplaceAllString(err.Error(), "[redacted DSN]")
	if password != "" {
		text = strings.ReplaceAll(text, password, "[redacted password]")
	}
	if text == err.Error() {
		return err
	}
	return &redactedError{err: err, message: text}
}

// redactedError 只换文案，errors.Is / errors.As 仍能拆到原错误。
type redactedError struct {
	err     error
	message string
}

func (e *redactedError) Error() string { return e.message }
func (e *redactedError) Unwrap() error { return e.err }

func (w *commandLog) flush() {
	switch {
	case w.dropped:
		_, _ = fmt.Fprintln(w.dst, "[oversize PostgreSQL log line omitted]")
	case len(w.line) != 0:
		line := postgresURL.ReplaceAllLiteral(w.line, []byte("[redacted DSN]"))
		if len(w.password) != 0 {
			line = bytes.ReplaceAll(line, w.password, []byte("[redacted password]"))
		}
		_, _ = w.dst.Write(line)
	}
	w.line = w.line[:0]
	w.dropped = false
}
