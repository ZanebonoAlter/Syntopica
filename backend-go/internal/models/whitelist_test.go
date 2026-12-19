package models

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"testing"
)

type whitelistEntry struct {
	Name      string // 导出 struct 名
	Consumers string // 消费域
	Reason    string // 保留在 internal/models 的理由
}

// sharedModelWhitelist 是 internal/models 共享模型白名单的唯一权威登记处。
// 规则：新增/移除本包导出 struct 必须同步更新本表（go test ./internal/models/ 双向校验）。
var sharedModelWhitelist = []whitelistEntry{
	{Name: "AISettings", Consumers: "admin/dataenrichment/topicgraph", Reason: "AI 设置 KV，全域读"},
	{Name: "Article", Consumers: "reader/tagmanagement/topicgraph", Reason: "文章主实体"},
	{Name: "ArticleTopicTag", Consumers: "reader/tagmanagement/topicgraph", Reason: "文章-标签关联"},
	{Name: "Category", Consumers: "reader", Reason: "与 Feed 组合消费（Feed 共享连带）"},
	{Name: "EmbeddingQueue", Consumers: "tagmanagement/admin", Reason: "嵌入队列"},
	{Name: "Feed", Consumers: "reader/tagmanagement/discovery", Reason: "订阅源主实体"},
	{Name: "FirecrawlJob", Consumers: "reader/admin/dataenrichment", Reason: "抓取任务"},
	{Name: "ReadingBehavior", Consumers: "admin/reader", Reason: "阅读行为"},
	{Name: "SemanticLabel", Consumers: "tagmanagement/discovery/topicgraph", Reason: "语义标签"},
	{Name: "TagJob", Consumers: "tagmanagement/admin", Reason: "标签任务队列"},
	{Name: "TopicTag", Consumers: "tagmanagement/discovery/topicgraph", Reason: "标签主实体"},
	{Name: "TopicTagRelation", Consumers: "tagmanagement/topicgraph", Reason: "标签关系"},
	{Name: "AIProvider", Consumers: "admin/platform", Reason: "AI 路由配置"},
	{Name: "AIRoute", Consumers: "admin/platform", Reason: "AI 路由配置"},
	{Name: "AIRouteProvider", Consumers: "admin/platform", Reason: "AI 路由配置"},
	{Name: "AICallLog", Consumers: "admin/platform", Reason: "AI 调用日志"},
	{Name: "AICallStatsHourly", Consumers: "admin/platform", Reason: "AI 调用小时统计（显式迁移建表）"},
	{Name: "AIVendor", Consumers: "admin/platform/reader", Reason: "AI 供应商注册表（搜索凭据复用）"},
	{Name: "AIEmbeddingCache", Consumers: "tagmanagement/platform", Reason: "嵌入缓存"},
	{Name: "Notification", Consumers: "admin/tagmanagement/platform", Reason: "通知"},
	{Name: "AIModel", Consumers: "admin/platform", Reason: "AI 模型注册表（供应商模型配置）"},
	{Name: "AIRouteModel", Consumers: "platform", Reason: "AI 路由-模型关联配置"},
	{Name: "TranslationJob", Consumers: "app/platform/reader", Reason: "翻译任务队列"},
	{Name: "DetectionJob", Consumers: "app/platform/reader", Reason: "检测任务队列"},
	{Name: "FeedStats", Consumers: "reader", Reason: "非 GORM 例外：Feed.ToDict 签名耦合，暂留"},
}

func actualExportedStructs(t *testing.T) map[string]string {
	t.Helper()
	_, thisFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("无法通过 runtime.Caller 定位 whitelist_test.go")
	}
	dir := filepath.Dir(thisFile)
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("读取 models 目录失败: %v", err)
	}
	fset := token.NewFileSet()
	found := map[string]string{}
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || !strings.HasSuffix(name, ".go") || strings.HasSuffix(name, "_test.go") {
			continue
		}
		f, err := parser.ParseFile(fset, filepath.Join(dir, name), nil, 0)
		if err != nil {
			t.Fatalf("解析 %s 失败: %v", name, err)
		}
		for _, decl := range f.Decls {
			gd, ok := decl.(*ast.GenDecl)
			if !ok || gd.Tok != token.TYPE {
				continue
			}
			for _, spec := range gd.Specs {
				ts, ok := spec.(*ast.TypeSpec)
				if !ok || ts.Assign.IsValid() {
					continue
				}
				if _, ok := ts.Type.(*ast.StructType); !ok {
					continue
				}
				if ast.IsExported(ts.Name.Name) {
					found[ts.Name.Name] = name
				}
			}
		}
	}
	return found
}

func TestSharedModelWhitelistMatchesPackage(t *testing.T) {
	actual := actualExportedStructs(t)
	registered := map[string]whitelistEntry{}
	for _, entry := range sharedModelWhitelist {
		if entry.Name == "" {
			t.Fatal("白名单存在空模型名条目")
		}
		if _, dup := registered[entry.Name]; dup {
			t.Errorf("白名单重复登记: %s", entry.Name)
		}
		if strings.TrimSpace(entry.Consumers) == "" {
			t.Errorf("白名单条目 %s 缺消费域", entry.Name)
		}
		if strings.TrimSpace(entry.Reason) == "" {
			t.Errorf("白名单条目 %s 缺理由", entry.Name)
		}
		registered[entry.Name] = entry
	}

	var unregistered []string
	for name, file := range actual {
		if _, ok := registered[name]; !ok {
			unregistered = append(unregistered, name+"（"+file+"）")
		}
	}
	sort.Strings(unregistered)
	if len(unregistered) > 0 {
		t.Errorf("internal/models 存在未登记的导出 struct:\n  %s", strings.Join(unregistered, "\n  "))
	}

	var ghosts []string
	for name := range registered {
		if _, ok := actual[name]; !ok {
			ghosts = append(ghosts, name)
		}
	}
	sort.Strings(ghosts)
	if len(ghosts) > 0 {
		t.Errorf("白名单存在不存在的 struct（幽灵条目）:\n  %s", strings.Join(ghosts, "\n  "))
	}

	t.Logf("shared model whitelist: %d 个导出 struct 与白名单表一一对应", len(actual))
}
