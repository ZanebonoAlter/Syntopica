package archtest

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// adminTagWritePattern 匹配 admin 侧对标签域两张表的写 SQL / 模型删除。
// move-topic-tag-maintenance-to-tagmanagement 后维护写入权归 tagmanagement；
// admin 只许调 tagmanagement.RunTopicTagMaintenance（coupling-map §4 守卫测试）。
const adminTagWritePattern = `UPDATE\s+semantic_labels|UPDATE\s+topic_tags|Delete\(&models\.SemanticLabel`

func TestAdminHasNoTagWriteSQL(t *testing.T) {
	internalDir := internalDirFromCaller(t)
	adminDir := filepath.Join(internalDir, "admin")
	re := regexp.MustCompile(adminTagWritePattern)
	var hits []string

	err := filepath.WalkDir(adminDir, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(internalDir, path)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		for i, line := range strings.Split(string(data), "\n") {
			if re.MatchString(line) {
				hits = append(hits, fmt.Sprintf("%s:%d: %s", rel, i+1, strings.TrimSpace(line)))
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("扫描 admin 文件失败: %v", err)
	}
	if len(hits) > 0 {
		t.Errorf("admin 侧不得直接写 semantic_labels / topic_tags（应调 tagmanagement.RunTopicTagMaintenance）:\n  %s", strings.Join(hits, "\n  "))
	}
}
