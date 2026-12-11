package service

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
	tagmodels "syntopica-backend/internal/tagmanagement/models"
	boardsvc "syntopica-backend/internal/tagmanagement/service/board"
	"syntopica-backend/internal/topicgraph/repository"
)

// TestCollectBoardTags_PGHonorsGroupBy is a regression guard for the
// SQLite↔PostgreSQL GROUP BY semantic gap (see standard/backend/testing.md,
// "改了发往真实 DB 的 SQL ... 必须有 testcontainer PG 用例").
//
// Background（quality-scoring-observability，2026-11-12 前以已退役的
// downgraded 列承载本守护）：SELECT 里的非聚合列必须进 GROUP BY——SQLite
// 容忍缺列、PostgreSQL 运行时 SQLSTATE 42803 直接打断全部版块日报。
// downgraded 列退役后由 match_reason/score 继续承载该契约。
//
// This test runs the real collectBoardTags query against a testcontainer
// pgvector container (production-isomorphic) so the GROUP BY contract is
// actually exercised.
func TestCollectBoardTags_PGHonorsGroupBy(t *testing.T) {
	db := testutil.SetupTestDB(t)

	// collectBoardTags reads the package-level repository.Repo singleton
	// (repository.Repo.DB()). Inject the test DB so the real SQL runs against
	// the isolated pgvector container.
	repository.Repo = repository.NewTopicGraphRepository(db)

	// --- seed the JOIN chain collectBoardTags walks:
	// feed -> article -> article_topic_tag <- topic_tag <- topic_tag_board_labels <- board
	feed := models.Feed{Title: "test-feed", URL: "https://example.com/feed-collect-board-tags"}
	require.NoError(t, db.Create(&feed).Error)

	board := models.SemanticLabel{Label: "test-board", Slug: "test-board-collect", LabelType: "board"}
	require.NoError(t, db.Create(&board).Error)

	// Two event tags: direct_hit 与 max_sim 各一（承载 GROUP BY 契约）。
	tagDirect := models.TopicTag{
		Slug: "ai-chip", Label: "AI芯片", Category: models.TagCategoryEvent, Status: "active",
	}
	tagDowngraded := models.TopicTag{
		Slug: "gpu-shortage", Label: "GPU短缺", Category: models.TagCategoryEvent, Status: "active",
	}
	require.NoError(t, db.Create(&tagDirect).Error)
	require.NoError(t, db.Create(&tagDowngraded).Error)

	// Board labels carry the per-tag match quality we assert on later.
	require.NoError(t, db.Create(&tagmodels.TopicTagBoardLabel{
		TopicTagID: tagDirect.ID, SemanticBoardID: board.ID,
		MatchReason: "direct_hit", Score: 1.0, AuxHits: 2,
	}).Error)
	require.NoError(t, db.Create(&tagmodels.TopicTagBoardLabel{
		TopicTagID: tagDowngraded.ID, SemanticBoardID: board.ID,
		MatchReason: "max_sim", Score: 0.7, AuxHits: 2,
	}).Error)

	// Article published "today" (inside collectBoardTags' [startOfDay, endOfDay)).
	now := time.Now()
	pubDate := time.Date(now.Year(), now.Month(), now.Day(), 12, 0, 0, 0, now.Location())
	art1 := models.Article{FeedID: feed.ID, Title: "a1", PubDate: &pubDate}
	art2 := models.Article{FeedID: feed.ID, Title: "a2", PubDate: &pubDate}
	require.NoError(t, db.Create(&art1).Error)
	require.NoError(t, db.Create(&art2).Error)

	require.NoError(t, db.Create(&models.ArticleTopicTag{ArticleID: art1.ID, TopicTagID: tagDirect.ID}).Error)
	require.NoError(t, db.Create(&models.ArticleTopicTag{ArticleID: art2.ID, TopicTagID: tagDowngraded.ID}).Error)
	// art2 同时挂两个标签：confirm-board-mount-by-corroboration 后单标签 max_sim
	// 是 tentative 不进日报，本测试验的是 GROUP BY 往返，不是确认状态。
	require.NoError(t, db.Create(&models.ArticleTopicTag{ArticleID: art2.ID, TopicTagID: tagDirect.ID}).Error)

	// --- act: run the real query. Pre-fix this returned SQLSTATE 42803.
	tags, articleIDSets, _, err := collectBoardTags(board.ID, now)
	require.NoError(t, err, "collectBoardTags must not fail on PostgreSQL (GROUP BY must include all non-aggregated SELECT columns)")
	require.Len(t, tags, 2, "both seeded event tags should be collected")
	require.Len(t, articleIDSets, 2)

	// Assert match_reason/score survive the GROUP BY round-trip — this is
	// the exact data the production bug silently dropped / crashed on.
	byLabel := make(map[string]repository.TagInput, len(tags))
	for _, tg := range tags {
		byLabel[tg.Label] = tg
	}
	assert.Equal(t, "direct_hit", byLabel["AI芯片"].MatchReason)
	assert.Equal(t, 1.0, byLabel["AI芯片"].Score)
	assert.Equal(t, "max_sim", byLabel["GPU短缺"].MatchReason)
	assert.Equal(t, 0.7, byLabel["GPU短缺"].Score)
}

// TestCollectBoardTags_PopulatesArticleContext verifies the representative article
// titles+summaries are injected into TagInput.ArticleContext, grounding the daily report
// LLM prompts in actual event content (fix for headline confusion).
func TestCollectBoardTags_PopulatesArticleContext(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repository.Repo = repository.NewTopicGraphRepository(db)

	feed := models.Feed{Title: "ctx-feed", URL: "https://example.com/feed-ctx"}
	require.NoError(t, db.Create(&feed).Error)

	board := models.SemanticLabel{Label: "ctx-board", Slug: "ctx-board", LabelType: "board"}
	require.NoError(t, db.Create(&board).Error)

	tag := models.TopicTag{
		Slug: "rate-cut", Label: "降准", Category: models.TagCategoryEvent, Status: "active",
	}
	require.NoError(t, db.Create(&tag).Error)
	require.NoError(t, db.Create(&tagmodels.TopicTagBoardLabel{
		TopicTagID: tag.ID, SemanticBoardID: board.ID,
		MatchReason: "direct_hit", Score: 1.0, AuxHits: 2,
	}).Error)

	now := time.Now()
	pubDate := time.Date(now.Year(), now.Month(), now.Day(), 12, 0, 0, 0, now.Location())
	art := models.Article{
		FeedID:           feed.ID,
		Title:            "央行宣布降准",
		AIContentSummary: "央行决定下调存款准备金率0.5个百分点。",
		PubDate:          &pubDate,
	}
	require.NoError(t, db.Create(&art).Error)
	require.NoError(t, db.Create(&models.ArticleTopicTag{ArticleID: art.ID, TopicTagID: tag.ID}).Error)

	tags, _, _, err := collectBoardTags(board.ID, now)
	require.NoError(t, err)
	require.Len(t, tags, 1)

	ctx := tags[0].ArticleContext
	assert.NotEmpty(t, ctx, "ArticleContext should be populated from representative article")
	assert.Contains(t, ctx, "央行宣布降准", "ArticleContext should include article title")
	assert.Contains(t, ctx, "央行决定下调", "ArticleContext should include article summary")
}

// seedBoardMount 建一个标签 + 它在本版块的一条挂载，返回 tag id。
// tagStatus 传空时按 active 建。
func seedBoardMount(t *testing.T, db *gorm.DB, boardID uint, slug, label, category, matchReason string, auxHits int, directionMismatch bool, tagStatus string) uint {
	t.Helper()
	if tagStatus == "" {
		tagStatus = "active"
	}
	tag := models.TopicTag{Slug: slug, Label: label, Category: category, Status: tagStatus}
	require.NoError(t, db.Create(&tag).Error)
	require.NoError(t, db.Create(&tagmodels.TopicTagBoardLabel{
		TopicTagID: tag.ID, SemanticBoardID: boardID,
		MatchReason: matchReason, Score: 0.9, AuxHits: auxHits, DirectionMismatch: directionMismatch,
	}).Error)
	return tag.ID
}

// seedTodayArticle 建一篇今天发布的文章并挂上给定标签。
func seedTodayArticle(t *testing.T, db *gorm.DB, feedID uint, title string, tagIDs ...uint) uint {
	t.Helper()
	now := time.Now()
	pubDate := time.Date(now.Year(), now.Month(), now.Day(), 12, 0, 0, 0, now.Location())
	art := models.Article{FeedID: feedID, Title: title, PubDate: &pubDate}
	require.NoError(t, db.Create(&art).Error)
	for _, id := range tagIDs {
		require.NoError(t, db.Create(&models.ArticleTopicTag{ArticleID: art.ID, TopicTagID: id}).Error)
	}
	return art.ID
}

// TestCollectBoardTags_EventAuxHitsTwoConfirms 守护确认条件 ④
// （confirm-single-event-by-aux-hits）：单 event 标签以 max_sim / weighted 挂载、
// 辅助词命中 ≥ 2 → confirmed，文章进日报 board 通道；aux_hits = 1 仍是单点巧合，
// tentative 被排除；keyword 的 aux_hits = 2 不算互证，同样排除。走真实 PostgreSQL
// 上 collectBoardTags JOIN ConfirmedPairsSubquery 的 SQL 派生，不是 Go 纯函数。
func TestCollectBoardTags_EventAuxHitsTwoConfirms(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repository.Repo = repository.NewTopicGraphRepository(db)

	feed := models.Feed{Title: "aux-hits-feed", URL: "https://example.com/feed-aux-hits"}
	require.NoError(t, db.Create(&feed).Error)
	board := models.SemanticLabel{Label: "aux-hits-board", Slug: "aux-hits-board", LabelType: "board"}
	require.NoError(t, db.Create(&board).Error)

	tagTwoHits := seedBoardMount(t, db, board.ID, "iran-retaliation", "伊朗拟反制美国封锁", models.TagCategoryEvent, "max_sim", 2, false, "")
	tagOneHit := seedBoardMount(t, db, board.ID, "iran-warning", "伊朗警告若特朗普重启战争", models.TagCategoryEvent, "max_sim", 1, false, "")
	tagKeyword := seedBoardMount(t, db, board.ID, "ai-generated", "AI 生成", models.TagCategoryKeyword, "max_sim", 2, false, "")

	artTwoHits := seedTodayArticle(t, db, feed.ID, "伊朗拟反制美国封锁", tagTwoHits)
	artOneHit := seedTodayArticle(t, db, feed.ID, "伊朗警告若特朗普重启战争", tagOneHit)
	artKeyword := seedTodayArticle(t, db, feed.ID, "是不是登录了反重力，就可以安全官方订阅？", tagKeyword)

	tags, articleIDSets, _, err := collectBoardTags(board.ID, time.Now())
	require.NoError(t, err)
	require.Len(t, tags, 1, "只有 aux_hits>=2 的 event 挂载进 board 通道")
	assert.Equal(t, tagTwoHits, tags[0].ID)
	assert.Equal(t, 1, tags[0].ArticleCount)
	require.Len(t, articleIDSets, 1)
	assert.Equal(t, []uint{artTwoHits}, articleIDSets[0])
	// 展平全部分区的文章集再断言，避免只对 tagTwoHits 自己的集合做空断言。
	allArticleIDs := make([]uint, 0)
	for _, set := range articleIDSets {
		allArticleIDs = append(allArticleIDs, set...)
	}
	assert.NotContains(t, allArticleIDs, artOneHit, "aux_hits=1 的 event 单挂载仍是 tentative，不进 board 通道")
	// keyword 先被主查询的 category=event 过滤排除；条件④的 keyword 边界由
	// TestConfirmedPairsSubquery_MatchesDeriveConfirmed 在 SQL 层守护。
	assert.NotContains(t, allArticleIDs, artKeyword, "keyword 不参与 board 通道（主查询 category=event 过滤）")
}

// TestConfirmedPairsSubquery_MatchesDeriveConfirmed 守护 Go 与 SQL 两份确认派生
// 逐条件等价（design D2）：同一组挂载，DeriveConfirmed（纯函数）与
// ConfirmedPairsSubquery（真实 PostgreSQL）必须给出相同的 confirmed 集合。
// 覆盖条件 ④ 的全部维度（event / keyword / person × max_sim / weighted ×
// aux_hits 0/1/2/3）、条件 ①②③、direction_mismatch 排除（两种取值）、
// tt.status 过滤与版块作用域。
func TestConfirmedPairsSubquery_MatchesDeriveConfirmed(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repository.Repo = repository.NewTopicGraphRepository(db)

	feed := models.Feed{Title: "equiv-feed", URL: "https://example.com/feed-confirmed-equiv"}
	require.NoError(t, db.Create(&feed).Error)
	board := models.SemanticLabel{Label: "equiv-board", Slug: "equiv-board", LabelType: "board"}
	require.NoError(t, db.Create(&board).Error)
	otherBoard := models.SemanticLabel{Label: "equiv-other-board", Slug: "equiv-other-board", LabelType: "board"}
	require.NoError(t, db.Create(&otherBoard).Error)

	type articleCase struct {
		name string
		// 每个挂载：category, matchReason, auxHits, directionMismatch, tagStatus（"" = active）。
		mounts [][5]any
		want   bool // 可见对口径（排除 direction_mismatch）
		// includeDirectionMismatch=true 时的期望；零值表示与 want 相同。
		wantIncludeMismatch bool
	}
	cases := []articleCase{
		// 条件 ④：event 以 max_sim / weighted 挂载且 aux_hits >= 2。
		{"event max_sim aux2", [][5]any{{"event", "max_sim", 2, false, ""}}, true, false},
		{"event weighted aux2", [][5]any{{"event", "weighted", 2, false, ""}}, true, false},
		{"event max_sim aux3", [][5]any{{"event", "max_sim", 3, false, ""}}, true, false},
		{"event max_sim aux1", [][5]any{{"event", "max_sim", 1, false, ""}}, false, false},
		{"event weighted aux1", [][5]any{{"event", "weighted", 1, false, ""}}, false, false},
		{"event max_sim aux0", [][5]any{{"event", "max_sim", 0, false, ""}}, false, false},
		// 条件 ④ 只认 event：keyword / person 的 aux_hits=2 不单独确认。
		{"keyword max_sim aux2", [][5]any{{"keyword", "max_sim", 2, false, ""}}, false, false},
		{"keyword weighted aux2", [][5]any{{"keyword", "weighted", 2, false, ""}}, false, false},
		{"person max_sim aux2", [][5]any{{"person", "max_sim", 2, false, ""}}, false, false},
		// 条件 ②：多锚点规则，不限类别。
		{"keyword hit_rate", [][5]any{{"keyword", "hit_rate", 2, false, ""}}, true, false},
		{"event direct_hit", [][5]any{{"event", "direct_hit", 2, false, ""}}, true, false},
		{"event composite_hit", [][5]any{{"event", "composite_hit", 0, false, ""}}, true, false},
		// 条件 ① / ③：两个独立标签。
		{"event aux1 + keyword aux1", [][5]any{{"event", "max_sim", 1, false, ""}, {"keyword", "max_sim", 1, false, ""}}, true, false},
		{"two keywords aux1", [][5]any{{"keyword", "max_sim", 1, false, ""}, {"keyword", "weighted", 1, false, ""}}, true, false},
		// 可见对边界：direction_mismatch 不进可见对（includeDirectionMismatch=true 时按条件 ④ 转正）；
		// 非 active 标签两侧都不计。
		{"event max_sim aux2 direction_mismatch", [][5]any{{"event", "max_sim", 2, true, ""}}, false, true},
		{"event max_sim aux2 disabled tag", [][5]any{{"event", "max_sim", 2, false, "disabled"}}, false, false},
	}

	caseByArticle := make(map[uint]articleCase, len(cases)+1)
	for i, tc := range cases {
		tagIDs := make([]uint, 0, len(tc.mounts))
		for j, m := range tc.mounts {
			tagIDs = append(tagIDs, seedBoardMount(t, db, board.ID,
				fmt.Sprintf("equiv-%d-%d", i, j), fmt.Sprintf("equiv tag %d-%d", i, j),
				m[0].(string), m[1].(string), m[2].(int), m[3].(bool), m[4].(string)))
		}
		caseByArticle[seedTodayArticle(t, db, feed.ID, tc.name, tagIDs...)] = tc
	}
	// 另一个版块上的 event max_sim aux2 挂载：不进本版块的确认集合。
	otherTag := seedBoardMount(t, db, otherBoard.ID, "equiv-other-board-tag", "equiv other board tag", models.TagCategoryEvent, "max_sim", 2, false, "")
	caseByArticle[seedTodayArticle(t, db, feed.ID, "other board only", otherTag)] = articleCase{name: "other board only"}

	for _, includeDirectionMismatch := range []bool{false, true} {
		t.Run(fmt.Sprintf("includeDirectionMismatch=%v", includeDirectionMismatch), func(t *testing.T) {
			// SQL 侧：真实 PostgreSQL 上跑日报 / 归档共用的派生子查询。
			sql, args := boardsvc.ConfirmedPairsSubquery(board.ID, includeDirectionMismatch)
			var sqlRows []struct {
				ArticleID uint `gorm:"column:article_id"`
				Confirmed bool `gorm:"column:confirmed"`
			}
			require.NoError(t, db.Raw("SELECT cp.article_id, cp.confirmed FROM ("+sql+") cp", args...).Scan(&sqlRows).Error)
			sqlConfirmed := make(map[uint]bool, len(sqlRows))
			for _, r := range sqlRows {
				sqlConfirmed[r.ArticleID] = r.Confirmed
			}

			// Go 侧：按与 SQL 相同的可见对谓词取挂载，再喂给纯函数。
			var linkRows []struct {
				ArticleID   uint   `gorm:"column:article_id"`
				Category    string `gorm:"column:category"`
				MatchReason string `gorm:"column:match_reason"`
				AuxHits     int    `gorm:"column:aux_hits"`
			}
			q := db.Table("article_topic_tags AS att").
				Select("att.article_id, tt.category, tbl.match_reason, tbl.aux_hits").
				Joins("JOIN topic_tags tt ON tt.id = att.topic_tag_id AND tt.status = ?", "active").
				Joins("JOIN topic_tag_board_labels tbl ON tbl.topic_tag_id = tt.id").
				Where("tbl.semantic_board_id = ?", board.ID)
			if !includeDirectionMismatch {
				q = q.Where("NOT COALESCE(tbl.direction_mismatch, false)")
			}
			require.NoError(t, q.Scan(&linkRows).Error)
			linksByArticle := make(map[uint][]boardsvc.MountLink)
			for _, r := range linkRows {
				linksByArticle[r.ArticleID] = append(linksByArticle[r.ArticleID], boardsvc.MountLink{
					Category: r.Category, MatchReason: r.MatchReason, AuxHits: r.AuxHits,
				})
			}

			for articleID, tc := range caseByArticle {
				want := tc.want
				if includeDirectionMismatch && tc.wantIncludeMismatch {
					want = true
				}
				goConfirmed := boardsvc.DeriveConfirmed(linksByArticle[articleID])
				assert.Equal(t, want, goConfirmed, "Go DeriveConfirmed: %s", tc.name)
				assert.Equal(t, goConfirmed, sqlConfirmed[articleID], "SQL ConfirmedPairsSubquery must agree with Go DeriveConfirmed: %s", tc.name)
			}
		})
	}
}
