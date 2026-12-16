package archtest

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// appNoSQLPattern 匹配 app 层直接写业务表的 GORM 形态。
const appNoSQLPattern = `\.Model\(|\.Updates?\(|\.Delete\(|\.Create\(|\.Exec\(|\.Raw\(`

// appNoSQLBaseline 是 app 目录直写 SQL 的存量基线（相对 internal/），只降不升。
// 空基线：app 只做装配与域门面调用（B2 move-stale-state-reset-to-domains）。
var appNoSQLBaseline = map[string]bool{}

func TestAppDoesNotWriteSQLDirectly(t *testing.T) {
	internalDir := internalDirFromCaller(t)
	appDir := filepath.Join(internalDir, "app")
	re := regexp.MustCompile(appNoSQLPattern)
	hits := map[string][]string{}

	err := filepath.WalkDir(appDir, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(internalDir, path)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		if !strings.HasSuffix(rel, ".go") || strings.HasSuffix(rel, "_test.go") {
			return nil
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		for i, line := range strings.Split(string(data), "\n") {
			if re.MatchString(line) {
				hits[rel] = append(hits[rel], fmt.Sprintf("%s:%d: %s", rel, i+1, strings.TrimSpace(line)))
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("扫描 app 文件失败: %v", err)
	}

	var violations []string
	hitFiles := make([]string, 0, len(hits))
	for file := range hits {
		hitFiles = append(hitFiles, file)
	}
	sort.Strings(hitFiles)
	for _, file := range hitFiles {
		if appNoSQLBaseline[file] {
			continue
		}
		violations = append(violations, fmt.Sprintf("%s（基线外新增，命中 %d 处）: %s",
			file, len(hits[file]), strings.Join(hits[file], "; ")))
	}
	if len(violations) > 0 {
		t.Errorf("app 不得直接写业务表 SQL（.Model( / .Update(s)( / .Delete( / .Create( / .Exec( / .Raw(），发现基线外文件:\n  %s", strings.Join(violations, "\n  "))
	}

	baselineFiles := make([]string, 0, len(appNoSQLBaseline))
	for file := range appNoSQLBaseline {
		baselineFiles = append(baselineFiles, file)
	}
	sort.Strings(baselineFiles)
	for _, file := range baselineFiles {
		if len(hits[file]) == 0 {
			t.Logf("可从基线移除（已不再直接写 SQL）: %s", file)
		}
	}
}
