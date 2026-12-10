package handler

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestBoardArticlesTentativeFilter(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:tentative-%d?mode=memory&cache=shared", time.Now().UnixNano())), &gorm.Config{})
	require.NoError(t, err)
	for _, ddl := range []string{
		`CREATE TABLE feeds (id INTEGER PRIMARY KEY, title TEXT)`, `INSERT INTO feeds VALUES (1, 'feed'),(2, 'other feed')`,
		`CREATE TABLE articles (id INTEGER PRIMARY KEY, feed_id INTEGER, pub_date DATETIME, title TEXT)`,
		`CREATE TABLE topic_tags (id INTEGER PRIMARY KEY, label TEXT, category TEXT, description TEXT, status TEXT)`,
		`CREATE TABLE article_topic_tags (article_id INTEGER, topic_tag_id INTEGER)`,
		`CREATE TABLE topic_tag_board_labels (topic_tag_id INTEGER, semantic_board_id INTEGER, score REAL, match_reason TEXT, direction_mismatch BOOLEAN, aux_hits INTEGER)`,
		`CREATE TABLE board_daily_reports (id INTEGER PRIMARY KEY, semantic_board_id INTEGER, period_date DATE)`,
		`CREATE TABLE daily_report_sections (id INTEGER PRIMARY KEY, report_id INTEGER)`,
		`CREATE TABLE daily_report_threads (id INTEGER PRIMARY KEY, section_id INTEGER, related_article_ids TEXT)`,
		`INSERT INTO articles VALUES (1,2,'2026-11-30','tentative'),(2,1,'2026-11-30','confirmed'),(3,1,'2026-11-30','event aux2 confirmed'),(4,2,'2026-11-30','keyword aux2 tentative')`,
		`INSERT INTO topic_tags VALUES (1,'event','event','','active'),(2,'keyword','keyword','','active'),(3,'event aux2','event','','active'),(4,'keyword aux2','keyword','','active')`,
		`INSERT INTO article_topic_tags VALUES (1,1),(2,1),(2,2),(3,3),(4,4)`,
		`INSERT INTO topic_tag_board_labels VALUES (1,10,0.9,'max_sim',0,1),(2,10,0.9,'direct_hit',0,2),(3,10,0.9,'max_sim',0,2),(4,10,0.9,'max_sim',0,2)`,
	} {
		require.NoError(t, db.Exec(ddl).Error)
	}
	h := &semanticBoardHandler{db: db}
	for _, tc := range []struct {
		name, query string
		ids         []int
		count       float64
		// tentative 非空时逐篇核对行内标记（Go 派生），空则表示不核对。
		tentative map[int]bool
	}{
		{"default filters tentative", "", []int{2, 3}, 2, map[int]bool{3: false, 2: false}},
		{"include returns all", "?tentative=include", []int{2, 1, 3, 4}, 0, map[int]bool{4: true, 3: false, 1: true}},
		{"count follows other filters", "?feed_id=2", []int{}, 2, nil},
		{"feed without tentative rows", "?feed_id=1", []int{2, 3}, 0, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(w)
			c.Request = httptest.NewRequest(http.MethodGet, "/10/articles"+tc.query, nil)
			c.Params = gin.Params{{Key: "id", Value: "10"}}
			h.getBoardArticles(c)
			require.Equal(t, http.StatusOK, w.Code, w.Body.String())
			var body struct {
				Data []struct {
					ID        int  `json:"id"`
					Tentative bool `json:"tentative"`
				} `json:"data"`
				TentativeCount float64 `json:"tentative_count"`
			}
			require.NoError(t, json.Unmarshal(w.Body.Bytes(), &body))
			ids := make([]int, 0, len(body.Data))
			gotTentative := make(map[int]bool, len(body.Data))
			for _, row := range body.Data {
				ids = append(ids, row.ID)
				gotTentative[row.ID] = row.Tentative
			}
			require.Equal(t, tc.ids, ids)
			require.Equal(t, tc.count, body.TentativeCount)
			for id, want := range tc.tentative {
				require.Equal(t, want, gotTentative[id], "article %d tentative flag", id)
			}
		})
	}
}

func TestBoardArticlesWeakEvidenceUsesStrongestMatch(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:weak-evidence-%d?mode=memory&cache=shared", time.Now().UnixNano())), &gorm.Config{})
	require.NoError(t, err)
	for _, ddl := range []string{
		`CREATE TABLE feeds (id INTEGER PRIMARY KEY, title TEXT)`, `INSERT INTO feeds VALUES (1, 'feed')`,
		`CREATE TABLE articles (id INTEGER PRIMARY KEY, feed_id INTEGER, pub_date DATETIME, title TEXT)`,
		`CREATE TABLE topic_tags (id INTEGER PRIMARY KEY, label TEXT, category TEXT, description TEXT, status TEXT)`,
		`CREATE TABLE article_topic_tags (article_id INTEGER, topic_tag_id INTEGER)`,
		`CREATE TABLE topic_tag_board_labels (topic_tag_id INTEGER, semantic_board_id INTEGER, score REAL, match_reason TEXT, direction_mismatch BOOLEAN, aux_hits INTEGER)`,
		`CREATE TABLE board_daily_reports (id INTEGER PRIMARY KEY, semantic_board_id INTEGER, period_date DATE)`,
		`CREATE TABLE daily_report_sections (id INTEGER PRIMARY KEY, report_id INTEGER)`,
		`CREATE TABLE daily_report_threads (id INTEGER PRIMARY KEY, section_id INTEGER, related_article_ids TEXT)`,
		`INSERT INTO articles VALUES (1,1,'2026-11-30','three max-sim events'),(2,1,'2026-11-30','tentative keyword'),(3,1,'2026-11-30','tentative weighted'),(4,1,'2026-11-30','max-sim + direct-hit mix')`,
		`INSERT INTO topic_tags VALUES (1,'event 1','event','','active'),(2,'event 2','event','','active'),(3,'event 3','event','','active'),(4,'keyword','keyword','','active'),(5,'weighted','event','','active'),(6,'direct','event','','active'),(7,'mix-max-sim','event','','active')`,
		`INSERT INTO article_topic_tags VALUES (1,1),(1,2),(1,3),(2,4),(3,5),(4,6),(4,7)`,
		`INSERT INTO topic_tag_board_labels VALUES (1,10,0.9,'max_sim',0,2),(2,10,0.9,'max_sim',0,2),(3,10,0.9,'max_sim',0,2),(4,10,0.9,'max_sim',0,2),(5,10,0.9,'weighted',0,0),(6,10,0.7,'direct_hit',0,2),(7,10,0.9,'max_sim',0,0)`,
	} {
		require.NoError(t, db.Exec(ddl).Error)
	}
	h := &semanticBoardHandler{db: db}
	for _, tc := range []struct {
		articleID int
		weak      bool
	}{
		// article 1: 三个 max_sim 全 confirmed，但 max_sim 本身就是弱证据（D6：两者并存不互斥）
		// article 4: direct_hit(强) + max_sim(hits=0) 混合——改动前「任一强即不弱」，扩展后仍不弱（R-1 回归）
		{1, true}, {2, true}, {3, true}, {4, false},
	} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest(http.MethodGet, "/10/articles?tentative=include&per_page=100", nil)
		c.Params = gin.Params{{Key: "id", Value: "10"}}
		h.getBoardArticles(c)
		require.Equal(t, http.StatusOK, w.Code, w.Body.String())
		var body struct {
			Data []struct {
				ID           int  `json:"id"`
				WeakEvidence bool `json:"weak_evidence"`
			} `json:"data"`
		}
		require.NoError(t, json.Unmarshal(w.Body.Bytes(), &body))
		found := false
		for _, row := range body.Data {
			if row.ID == tc.articleID {
				found = true
				require.Equal(t, tc.weak, row.WeakEvidence, "article %d", tc.articleID)
			}
		}
		require.True(t, found, "article %d missing", tc.articleID)
	}
}

func TestBoardArticlesOmitTranslationFields(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:board-translation-%d?mode=memory&cache=shared", time.Now().UnixNano())), &gorm.Config{})
	require.NoError(t, err)
	for _, ddl := range []string{
		`CREATE TABLE feeds (id INTEGER PRIMARY KEY, title TEXT)`, `INSERT INTO feeds VALUES (1, 'feed')`,
		`CREATE TABLE articles (id INTEGER PRIMARY KEY, feed_id INTEGER, pub_date DATETIME, title TEXT, content TEXT, translated_title TEXT, translated_content TEXT, translation_status TEXT, translation_error TEXT, translated_at DATETIME)`,
		`INSERT INTO articles VALUES (1,1,'2026-12-09','Original title','Original body','译文标题','译文正文','complete','','2026-12-09 12:00:00')`,
		`CREATE TABLE topic_tags (id INTEGER PRIMARY KEY, label TEXT, category TEXT, description TEXT, status TEXT)`,
		`INSERT INTO topic_tags VALUES (1,'event','event','','active')`,
		`CREATE TABLE article_topic_tags (article_id INTEGER, topic_tag_id INTEGER)`,
		`INSERT INTO article_topic_tags VALUES (1,1)`,
		`CREATE TABLE topic_tag_board_labels (topic_tag_id INTEGER, semantic_board_id INTEGER, score REAL, match_reason TEXT, direction_mismatch BOOLEAN, aux_hits INTEGER)`,
		`INSERT INTO topic_tag_board_labels VALUES (1,10,0.9,'direct_hit',0,2)`,
		`CREATE TABLE board_daily_reports (id INTEGER PRIMARY KEY, semantic_board_id INTEGER, period_date DATE)`,
		`CREATE TABLE daily_report_sections (id INTEGER PRIMARY KEY, report_id INTEGER)`,
		`CREATE TABLE daily_report_threads (id INTEGER PRIMARY KEY, section_id INTEGER, related_article_ids TEXT)`,
	} {
		require.NoError(t, db.Exec(ddl).Error)
	}

	h := &semanticBoardHandler{db: db}
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/10/articles?sort=time&tentative=include", http.NoBody)
	ctx.Params = gin.Params{{Key: "id", Value: "10"}}
	h.getBoardArticles(ctx)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())

	var body struct {
		Success bool                     `json:"success"`
		Data    []map[string]interface{} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &body))
	require.True(t, body.Success)
	require.NotEmpty(t, body.Data)
	require.Equal(t, "Original title", body.Data[0]["title"])
	require.Equal(t, "Original body", body.Data[0]["content"])
	for _, key := range []string{
		"translated_title",
		"translated_content",
		"translation_status",
		"translation_error",
		"translated_at",
	} {
		require.NotContains(t, body.Data[0], key)
	}
}

func TestMatchTier(t *testing.T) {
	// downgraded 标记已于 2026-11-12 退役：max_sim 统一 tier 2。
	cases := []struct {
		reason string
		want   int
	}{
		// direct_hit → tier 0 (best)
		{"direct_hit", 0},
		// hit_rate → tier 1
		{"hit_rate", 1},
		// max_sim → tier 2
		{"max_sim", 2},
		// weighted → tier 3 (weakest)
		{"weighted", 3},
		// unknown reason → tier 3 (safe fallback)
		{"unknown", 3},
		{"", 3},
	}
	for _, c := range cases {
		got := MatchTier(c.reason)
		if got != c.want {
			t.Errorf("MatchTier(%q) = %d, want %d", c.reason, got, c.want)
		}
	}
}
