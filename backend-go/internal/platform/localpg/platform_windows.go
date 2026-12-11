package localpg

import (
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
)

func protectPrivate(path string) error {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return err
	}
	sd, err := windows.SecurityDescriptorFromString("D:P(A;;FA;;;" + user.User.Sid.String() + ")")
	if err != nil {
		return err
	}
	dacl, _, err := sd.DACL()
	if err != nil {
		return err
	}
	return windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT,
		windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, dacl, nil)
}

func lockFile(f *os.File) error {
	var offset windows.Overlapped
	return windows.LockFileEx(windows.Handle(f.Fd()),
		windows.LOCKFILE_EXCLUSIVE_LOCK|windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &offset)
}

func identifiesPostgres(_ context.Context, pid int, expected string) (alive, owned bool, err error) {
	if pid <= 0 || pid > math.MaxUint32 {
		return false, false, fmt.Errorf("invalid postmaster PID")
	}
	p, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.SYNCHRONIZE, false, uint32(pid))
	if errors.Is(err, windows.ERROR_INVALID_PARAMETER) {
		return false, false, nil
	}
	if err != nil {
		return true, false, err
	}
	defer func() { _ = windows.CloseHandle(p) }()
	state, err := windows.WaitForSingleObject(p, 0)
	if err != nil {
		return true, false, err
	}
	if state == windows.WAIT_OBJECT_0 {
		return false, false, nil
	}
	buf := make([]uint16, 32768)
	n := uint32(len(buf))
	if err := windows.QueryFullProcessImageName(p, 0, &buf[0], &n); err != nil {
		return true, false, err
	}
	path := filepath.Clean(windows.UTF16ToString(buf[:n]))
	return true, strings.EqualFold(path, expected), nil
}
