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

// appNoSQLMethods 是 app 层禁止直接调用的写库方法名（GORM 链式写 API +
// database/sql 逃生口）。匹配只按「方法名 + 左括号」，不要求方法名前面紧跟 `.`：
// 链式调用把点留在上一行尾、方法名落在下一行行首是 gofmt 合法排版（搬家前的
// resetStaleStates 就是这个写法），带点的模式会把整条语句漏掉。
var appNoSQLMethods = []string{
	"Model",
	"Save",
	"Create",
	"CreateInBatches",
	"FirstOrCreate",
	"FirstOrInit",
	"Update",
	"Updates",
	"UpdateColumn",
	"UpdateColumns",
	"Delete",
	"Exec",
	"ExecContext",
	"Raw",
	"RawContext",
	"AutoMigrate",
}

// appNoSQLBaseline 是 app 目录直写 SQL 的存量基线（相对 internal/），只降不升。
// 空基线：app 只做装配与域门面调用（B2 move-stale-state-reset-to-domains）。
var appNoSQLBaseline = map[string]bool{}

func appNoSQLRegexp() *regexp.Regexp {
	return regexp.MustCompile(`\b(?:` + strings.Join(appNoSQLMethods, "|") + `)\s*\(`)
}

// appNoSQLHits 扫一份源码，返回命中条目（含行号）：
//  1. 逐行匹配——能给出准确行号，覆盖「方法名在行首」的跨行链式排版；
//  2. 整文件空白归一再匹配——兜底方法名与左括号被换行拆开的形态（逐行看不到
//     完整调用），此时只能报到文件级。
func appNoSQLHits(rel string, data []byte, re *regexp.Regexp) []string {
	var hits []string
	for i, line := range strings.Split(string(data), "\n") {
		if re.MatchString(line) {
			hits = append(hits, fmt.Sprintf("%s:%d: %s", rel, i+1, strings.TrimSpace(line)))
		}
	}
	if len(hits) > 0 {
		return hits
	}
	if re.MatchString(strings.Join(strings.Fields(string(data)), " ")) {
		hits = append(hits, fmt.Sprintf("%s: 跨行调用命中（空白归一后才完整，行号不可用）", rel))
	}
	return hits
}

func TestAppDoesNotWriteSQLDirectly(t *testing.T) {
	internalDir := internalDirFromCaller(t)
	appDir := filepath.Join(internalDir, "app")
	re := appNoSQLRegexp()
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
		if fileHits := appNoSQLHits(rel, data, re); len(fileHits) > 0 {
			hits[rel] = fileHits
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
		t.Errorf("app 不得直接写业务表 SQL（%s），发现基线外文件:\n  %s",
			strings.Join(appNoSQLMethods, " / "), strings.Join(violations, "\n  "))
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

// TestAppNoSQLGuardCatchesChainOnNextLine 是守卫自身的回归：模式再被改窄
// （例如又要求方法名前有 `.`、或丢掉某个写方法）时必须先在这里红，而不是在
// 真实代码里静默漏检。
func TestAppNoSQLGuardCatchesChainOnNextLine(t *testing.T) {
	re := appNoSQLRegexp()

	// 跨行链式：点留上一行尾、方法名在下一行行首（gofmt 合法，搬家前的
	// resetStaleStates 排版）。逐行匹配必须能命中，不依赖空白归一兜底。
	crossLine := "database.DB.\n\tModel(&feed).\n\tWhere(\"refresh_status = ?\", \"refreshing\").\n\tUpdates(map[string]any{\n\t\t\"refresh_status\": \"idle\",\n\t})\n"
	hits := appNoSQLHits("synthetic_crossline.go", []byte(crossLine), re)
	if len(hits) != 2 {
		t.Fatalf("跨行链式应命中 Model( 与 Updates( 两行，实际 %d 条: %v", len(hits), hits)
	}
	for _, want := range []string{"Model(", "Updates("} {
		var found bool
		for _, hit := range hits {
			if strings.Contains(hit, want) {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("跨行链式漏掉 %s，命中: %v", want, hits)
		}
	}

	// 方法名与左括号之间被换行拆开：逐行看不到完整调用，靠空白归一兜底。
	splitCall := "database.DB.Save\n\t(&feed)\n"
	if hits := appNoSQLHits("synthetic_split.go", []byte(splitCall), re); len(hits) != 1 {
		t.Errorf("跨行调用 Save\\n( 应命中 1 条，实际 %v", hits)
	}

	// 常见写库形态逐个过：任一漏掉都说明方法名集合被改窄。
	for _, single := range []string{
		"db.Save(&feed)",
		"db.Create(&feed)",
		"db.CreateInBatches(&jobs, 100)",
		"db.FirstOrCreate(&job, cond)",
		"db.UpdateColumn(\"status\", \"idle\")",
		"db.UpdateColumns(map[string]any{\"status\": \"idle\"})",
		"db.ExecContext(ctx, \"UPDATE feeds SET refresh_status = 'idle'\")",
		"db.Raw(\"UPDATE feeds SET refresh_status = 'idle'\").Scan(&rows)",
		"db.Unscoped().Delete(&feed)",
		"db.AutoMigrate(&feed)",
	} {
		if hits := appNoSQLHits("synthetic_single.go", []byte(single), re); len(hits) != 1 {
			t.Errorf("%q 应命中 1 条，实际 %v", single, hits)
		}
	}

	// 装配层合法代码：把 DB 句柄当参数传、读路径不收尾的链，不算写 SQL。
	for _, clean := range []string{
		"router := registerRoutes(database.DB)",
		"if database.DB == nil {}",
		"logging.Infof(\"Reset %d feed(s) stuck in 'refreshing' state\", n)",
		"reader.InitRepository(database.DB)",
	} {
		if hits := appNoSQLHits("synthetic_clean.go", []byte(clean), re); len(hits) != 0 {
			t.Errorf("%q 不该命中，实际 %v", clean, hits)
		}
	}
}
