package archtest

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"testing"
)

// handlerDBPattern 匹配 handler 直接访问数据库的三种形态。
const handlerDBPattern = `database\.DB\b|\.Raw\(|\.Exec\(`

// handlerDBBaseline 是存量 handler 直接访问 DB 的基线（相对 internal/）。
// 只降不升：新命中即 fail；基线内文件不再命中时打印提醒，人工移除条目。
var handlerDBBaseline = map[string]bool{
	"admin/handler/ai_health_handler.go":                          true,
	"admin/handler/analysis_pause_handler.go":                     true,
	"admin/handler/comtrade_settings_handler.go":                  true,
	"admin/handler/fred_settings_handler.go":                      true,
	"discovery/handler/candidate_catalog_handler.go":              true,
	"discovery/handler/discovery_handler.go":                      true,
	"discovery/handler/preference_profile_handler.go":             true,
	"discovery/handler/route_param_option_handler.go":             true,
	"tagmanagement/handler/board_article_daily_counts_handler.go": true,
	"tagmanagement/handler/embedding_queue_status.go":             true,
	"tagmanagement/handler/watched_tags_handler.go":               true,
}

func internalDirFromCaller(t *testing.T) string {
	t.Helper()
	_, thisFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("无法通过 runtime.Caller 定位 archtest 测试文件")
	}
	// thisFile = <repo>/backend-go/internal/archtest/handler_db_test.go
	return filepath.Dir(filepath.Dir(thisFile))
}

func TestHandlersDoNotAccessDatabaseDirectly(t *testing.T) {
	internalDir := internalDirFromCaller(t)
	re := regexp.MustCompile(handlerDBPattern)
	hits := map[string][]string{}

	err := filepath.WalkDir(internalDir, func(path string, d fs.DirEntry, walkErr error) error {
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
		parts := strings.Split(rel, "/")
		if len(parts) < 3 || parts[1] != "handler" {
			return nil
		}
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
		t.Fatalf("扫描 handler 文件失败: %v", err)
	}

	var violations []string
	hitFiles := make([]string, 0, len(hits))
	for file := range hits {
		hitFiles = append(hitFiles, file)
	}
	sort.Strings(hitFiles)
	for _, file := range hitFiles {
		if handlerDBBaseline[file] {
			continue
		}
		violations = append(violations, fmt.Sprintf("%s（基线外新增，命中 %d 处）", file, len(hits[file])))
	}
	if len(violations) > 0 {
		t.Errorf("handler 不得直接访问数据库（database.DB / .Raw( / .Exec(），发现基线外文件:\n  %s", strings.Join(violations, "\n  "))
	}

	baselineFiles := make([]string, 0, len(handlerDBBaseline))
	for file := range handlerDBBaseline {
		baselineFiles = append(baselineFiles, file)
	}
	sort.Strings(baselineFiles)
	for _, file := range baselineFiles {
		if len(hits[file]) == 0 {
			t.Logf("可从基线移除（已不再直接访问 DB）: %s", file)
		}
	}
}
