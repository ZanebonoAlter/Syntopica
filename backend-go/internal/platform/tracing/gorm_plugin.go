package tracing

import (
	"context"
	"errors"
	"regexp"
	"strings"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
	"gorm.io/gorm"
)

// GORMTracePlugin 是 GORM 插件，通过 callback 给每个数据库操作创建
// SpanKind=Client span（携带 db.system / db.operation / db.statement），
// 挂在当前 trace 父节点下。
//
// 自写而非使用 gorm.io/plugin/opentelemetry：后者最新版 v0.1.16 强制要求
// gorm v1.30，会把项目的 gorm 从 v1.25.12 大版本升级。本 change 范围是补
// trace 能力，不应顺带升级核心数据层依赖，故自写轻量插件（gorm 保持 v1.25）。
type GORMTracePlugin struct {
	tracer trace.Tracer
}

// NewGORMPlugin 返回挂载到 db.Use 的 GORM trace 插件。
func NewGORMPlugin() *GORMTracePlugin {
	return &GORMTracePlugin{tracer: otel.Tracer(ServiceName)}
}

// Name 实现 gorm.Plugin。
func (p *GORMTracePlugin) Name() string { return "otel:gorm-tracing" }

// Initialize 为 create/query/update/delete/row/raw 注册 before/after callback。
// GORM 的 Before/After 在各操作 processor（Create/Query/...）上，非 Callbacks 顶层。
func (p *GORMTracePlugin) Initialize(db *gorm.DB) error {
	cb := db.Callback()
	// create
	if err := cb.Create().Before("gorm:create").Register("otel:before:create", p.before("create")); err != nil {
		return err
	}
	if err := cb.Create().After("gorm:create").Register("otel:after:create", p.after("create")); err != nil {
		return err
	}
	// query
	if err := cb.Query().Before("gorm:query").Register("otel:before:query", p.before("query")); err != nil {
		return err
	}
	if err := cb.Query().After("gorm:query").Register("otel:after:query", p.after("query")); err != nil {
		return err
	}
	// update
	if err := cb.Update().Before("gorm:update").Register("otel:before:update", p.before("update")); err != nil {
		return err
	}
	if err := cb.Update().After("gorm:update").Register("otel:after:update", p.after("update")); err != nil {
		return err
	}
	// delete
	if err := cb.Delete().Before("gorm:delete").Register("otel:before:delete", p.before("delete")); err != nil {
		return err
	}
	if err := cb.Delete().After("gorm:delete").Register("otel:after:delete", p.after("delete")); err != nil {
		return err
	}
	// row
	if err := cb.Row().Before("gorm:row").Register("otel:before:row", p.before("row")); err != nil {
		return err
	}
	if err := cb.Row().After("gorm:row").Register("otel:after:row", p.after("row")); err != nil {
		return err
	}
	// raw
	if err := cb.Raw().Before("gorm:raw").Register("otel:before:raw", p.before("raw")); err != nil {
		return err
	}
	if err := cb.Raw().After("gorm:raw").Register("otel:after:raw", p.after("raw")); err != nil {
		return err
	}
	return nil
}

const rawTableIdentifier = `"(?:[^"]|"")+"|[a-z_][a-z0-9_$]*`

var rawWriteTarget = regexp.MustCompile(`(?i)^(?:delete from |insert into |update )(?:only )?(?:(?:` +
	rawTableIdentifier + `) ?\. ?)?(` + rawTableIdentifier + `)(?:$| ?\(| (?:where|set|values|default|returning|using|as)(?: |\(|$))`)

func shouldSkip(db *gorm.DB, op string) bool {
	stmt := db.Statement
	if stmt == nil {
		return true
	}
	if op == "raw" {
		return skipForRawSQL(stmt.SQL.String())
	}
	return skipForTable(stmt.Table)
}

func skipForTable(table string) bool {
	return table == (OtelSpan{}).TableName()
}

func skipForRawSQL(sql string) bool {
	// 不解析 WITH：漏跳只多一条 span，误跳会丢失业务追踪。
	sql = normalizeRawSQL(sql)
	target := rawWriteTarget.FindStringSubmatch(sql)
	if target == nil {
		return false
	}
	table := target[1]
	if table[0] == '"' {
		table = table[1 : len(table)-1] // PostgreSQL 的双引号标识符区分大小写。
	} else {
		table = strings.ToLower(table)
	}
	return skipForTable(table) && isSingleRawStatement(sql)
}

func normalizeRawSQL(sql string) string {
	const space = " \t\n\r\f\v"
	for {
		sql = strings.TrimLeft(sql, space)
		switch {
		case strings.HasPrefix(sql, "--"):
			end := strings.IndexAny(sql, "\r\n")
			if end < 0 {
				return ""
			}
			sql = sql[end+1:]
		case strings.HasPrefix(sql, "/*"):
			body, rest, closed := strings.Cut(sql[2:], "*/")
			if !closed || strings.Contains(body, "/*") {
				return "" // 不推断未闭合或嵌套注释之后的目标。
			}
			sql = rest
		default:
			return strings.Join(strings.FieldsFunc(sql, func(r rune) bool {
				return strings.ContainsRune(space, r)
			}), " ")
		}
	}
}

func isSingleRawStatement(sql string) bool {
	var quote byte
	for i := 0; i < len(sql); i++ {
		c := sql[i]
		if quote != 0 {
			if c == '\\' && quote == '\'' {
				return false // 转义含义取决于字符串写法及服务器配置。
			}
			if c == quote {
				if i+1 < len(sql) && sql[i+1] == quote {
					i++
				} else {
					quote = 0
				}
			}
			continue
		}
		switch c {
		case '\'', '"':
			quote = c
		case ';':
			return false
		case '$':
			if i+1 == len(sql) || sql[i+1] < '0' || sql[i+1] > '9' {
				return false // 只接受 $1 形式的参数，不尝试扫描美元引号。
			}
		case '-', '/':
			if strings.HasPrefix(sql[i:], "--") || strings.HasPrefix(sql[i:], "/*") {
				return false // 只归一化前导注释。
			}
		}
	}
	return quote == 0
}

type gormSpanKey struct {
	stmt *gorm.Statement
	op   string
}

type gormSpanState struct {
	span   trace.Span
	parent context.Context
}

func (p *GORMTracePlugin) before(op string) func(*gorm.DB) {
	return func(db *gorm.DB) {
		// 跳过 otel_spans 自身写入，避免 span → export → 写入 → span 自循环。
		if shouldSkip(db, op) {
			return
		}
		stmt := db.Statement
		ctx := stmt.Context
		if ctx == nil {
			ctx = context.Background()
		}
		newCtx, span := p.tracer.Start(ctx, "gorm."+op, trace.WithSpanKind(trace.SpanKindClient))
		key := gormSpanKey{stmt: stmt, op: op}
		stmt.Context = context.WithValue(newCtx, key, gormSpanState{span: span, parent: stmt.Context})
	}
}

func (p *GORMTracePlugin) after(op string) func(*gorm.DB) {
	return func(db *gorm.DB) {
		stmt := db.Statement
		if stmt == nil || stmt.Context == nil {
			return
		}
		state, ok := stmt.Context.Value(gormSpanKey{stmt: stmt, op: op}).(gormSpanState)
		if !ok {
			return
		}
		stmt.Context = state.parent
		span := state.span
		defer span.End()
		if !span.IsRecording() {
			return
		}
		attrs := []attribute.KeyValue{
			attribute.String("db.system", "postgresql"),
			attribute.String("db.operation", op),
		}
		if db.Statement.Table != "" {
			attrs = append(attrs, attribute.String("db.sql.table", db.Statement.Table))
		}
		if sql := db.Statement.SQL.String(); sql != "" {
			attrs = append(attrs, attribute.String("db.statement", truncateSQL(sql, 512)))
		}
		span.SetAttributes(attrs...)
		if db.Error != nil && !errors.Is(db.Error, gorm.ErrRecordNotFound) {
			span.RecordError(db.Error)
			span.SetStatus(codes.Error, db.Error.Error())
		}
	}
}

// 空白折叠与 db.sql.table 属性（表元数据可用时）共同帮助定位；
// 长投影或长注释仍可能把表名挤出截断后的 SQL。
func truncateSQL(s string, maxRunes int) string {
	if maxRunes <= 0 {
		return ""
	}
	s = strings.Join(strings.Fields(s), " ")
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return s
	}
	return string(runes[:maxRunes-1]) + "…"
}
