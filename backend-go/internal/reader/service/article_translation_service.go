package service

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/reader/repository"
)

const (
	translationOperation      = "reader.article_translate"
	translationChatTimeout    = 10 * time.Minute
	translationChunkMaxRunes  = 3000
	translationChunkMaxTokens = 4096
	translationTitleMaxTokens = 200
	translationTitleMaxRunes  = 500
	// translationCrawlWaitLimit bounds how long a job may wait for a crawl that
	// never finishes. Waiting releases the job with its attempt refunded, so
	// without a deadline the only visible symptom would be a forever-pending badge.
	translationCrawlWaitLimit = 2 * time.Hour
)

var (
	ErrTranslationNoContent  = errors.New("没有可翻译的正文")
	errTranslationAwaitCrawl = errors.New("translation: awaiting crawl")
)

// A rejected translation is not a transport failure. The worker must not
// spend its retry budget on a truncated, empty, echoed or damaged document.
type rejectedTranslation struct{ code, message string }

func (e *rejectedTranslation) Error() string { return e.message }

var (
	errTranslationTruncated = &rejectedTranslation{"translation_truncated", "译文达到模型输出上限"}
	errTranslationEmpty     = &rejectedTranslation{"translation_empty_output", "模型返回了空译文"}
	errTranslationEcho      = &rejectedTranslation{"translation_unchanged_output", "模型返回了未翻译的原文"}
	errTranslationLiterals  = &rejectedTranslation{"translation_changed_literals", "译文改动了链接、代码或 HTML 标签"}
)

type TranslationChatRouter interface {
	Chat(ctx context.Context, req airouter.ChatRequest) (*airouter.ChatResult, error)
	LogLocalFailure(ctx context.Context, req airouter.ChatRequest, failure airouter.LocalFailure)
}

type ArticleTranslationService struct {
	db     *gorm.DB
	once   sync.Once
	router TranslationChatRouter
}

func NewArticleTranslationService(db *gorm.DB) *ArticleTranslationService {
	return &ArticleTranslationService{db: db}
}

func NewArticleTranslationServiceWithRouter(db *gorm.DB, router TranslationChatRouter) *ArticleTranslationService {
	return &ArticleTranslationService{db: db, router: router}
}

func (s *ArticleTranslationService) resolveRouter() TranslationChatRouter {
	// NewRouter captures database.DB, so do not construct it before bootstrap.
	s.once.Do(func() {
		if s.router == nil {
			s.router = airouter.NewRouter()
		}
	})
	return s.router
}

// Translate completes one leased job. Keep the source snapshot on the job for
// the worker's error path too: an old error must not overwrite a new revision.
func (s *ArticleTranslationService) Translate(ctx context.Context, job *models.TranslationJob) error {
	db := s.db.WithContext(ctx)
	article, err := repository.BeginTranslationJob(db, job)
	if err != nil {
		return err
	}
	if job.Status == models.TranslationJobStatusCompleted {
		return nil // automatic work became unnecessary before it began
	}
	job.Article = article
	if !job.Force && job.Reason != models.TranslationReasonManualAPITrigger {
		// An older job can survive a source refresh that starts a new crawl.
		if err := checkTranslationCrawlReady(db, job, article); err != nil {
			return err
		}
	}

	source := articleTranslationSource(article)
	if strings.TrimSpace(source) == "" || mostlyChineseTranslationSource(source) {
		return repository.MarkTranslationJobCompleted(db, *job, models.TranslationStatusSkipped, "", "")
	}
	body, err := s.translateBody(ctx, job, source)
	if err != nil {
		return err
	}
	if body == "" {
		return repository.MarkTranslationJobCompleted(db, *job, models.TranslationStatusSkipped, "", "")
	}
	title := article.Title
	if input := strings.TrimSpace(title); input != "" {
		if translated, err := s.translateText(ctx, job, translationTitlePrompt, input, translationTitleMaxTokens); err == nil {
			title = truncateRunes(strings.Join(strings.Fields(translated), " "), translationTitleMaxRunes)
		}
	}
	return repository.MarkTranslationJobCompleted(db, *job, models.TranslationStatusComplete, title, body)
}

func checkTranslationCrawlReady(db *gorm.DB, job *models.TranslationJob, article *models.Article) error {
	// A job that keeps getting released never consumes an attempt, so a crawl
	// that never ends would spin forever. Past the deadline, translate whatever
	// source is already available instead of waiting any longer.
	if !job.CreatedAt.IsZero() && time.Since(job.CreatedAt) >= translationCrawlWaitLimit {
		return nil
	}
	switch article.FirecrawlStatus {
	case "pending", "processing":
		var feed models.Feed
		if err := db.Select("firecrawl_enabled").First(&feed, article.FeedID).Error; err != nil {
			return fmt.Errorf("查询全文抓取设置：%w", err)
		}
		if feed.FirecrawlEnabled {
			return errTranslationAwaitCrawl
		}
	case "failed":
		// A transient scrape failure also sets firecrawl_status=failed. If
		// its job is still active, the RSS fallback isn't ready yet.
		var active struct{ ID uint }
		res := db.Model(&models.FirecrawlJob{}).Select("id").
			Where("article_id = ? AND status IN (?, ?)", article.ID, models.JobStatusPending, models.JobStatusLeased).
			Limit(1).Find(&active)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 0 {
			return errTranslationAwaitCrawl
		}
	}
	return nil
}

func (s *ArticleTranslationService) translateBody(ctx context.Context, job *models.TranslationJob, source string) (string, error) {
	chunks := splitTranslationChunks(source)
	var body strings.Builder
	translated := false
	for i, chunk := range chunks {
		input := strings.TrimSpace(chunk.text)
		if chunk.verbatim || input == "" {
			body.WriteString(chunk.text)
			continue
		}
		output, err := s.translateText(ctx, job, translationBodyPrompt, input, translationChunkMaxTokens)
		if err != nil {
			return "", fmt.Errorf("正文第 %d/%d 段：%w", i+1, len(chunks), err)
		}
		translated = true
		body.WriteString(preserveTranslationWhitespace(chunk.text, output))
	}
	if !translated {
		return "", nil
	}
	return body.String(), nil
}

func (s *ArticleTranslationService) translateText(ctx context.Context, job *models.TranslationJob, prompt, input string, maxTokens int) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	callCtx, cancel := context.WithTimeout(ctx, translationChatTimeout)
	defer cancel()
	router := s.resolveRouter()
	req := airouter.ChatRequest{
		Capability:    airouter.CapabilityTopicTagging,
		Operation:     translationOperation,
		ThinkingLevel: airouter.ThinkingOff,
		MaxTokens:     &maxTokens,
		SessionID:     fmt.Sprintf("article_translation_%d_%d", job.ID, job.AttemptCount),
		Messages:      []airouter.Message{{Role: "system", Content: prompt}, {Role: "user", Content: input}},
		Metadata:      map[string]any{"article_id": job.ArticleID, "feed_id": job.FeedID, "job_id": job.ID},
	}
	result, err := router.Chat(callCtx, req)
	if err != nil {
		if invalid := rejectedProviderResponse(err); invalid != nil {
			// Router.Chat has already audited these provider attempts, including usage.
			return "", invalid
		}
		var providerErr *airouter.ProviderError
		if !errors.As(err, &providerErr) {
			code := "chat_unavailable"
			switch {
			case errors.Is(err, airouter.ErrRouteNotFound):
				code = "route_not_found"
			case errors.Is(err, airouter.ErrNoProviders):
				code = "no_providers"
			}
			router.LogLocalFailure(ctx, req, airouter.LocalFailure{Code: code, Message: err.Error()})
		}
		return "", fmt.Errorf("模型调用失败：%w", err)
	}
	output, invalid := checkTranslationOutput(result, input, maxTokens)
	if invalid != nil {
		failure := airouter.LocalFailure{Code: invalid.code, Message: invalid.Error()}
		if result != nil {
			failure.RouteName, failure.ProviderName, failure.ModelName = result.RouteName, result.ProviderName, result.ModelName
			failure.ResponseSnippet = result.Content
		}
		router.LogLocalFailure(ctx, req, failure)
		return "", invalid
	}
	return output, nil
}

// Chat normalizes a blank HTTP 200 into a ProviderError and may join it with
// other providers' errors. Inspect all leaves, not just errors.As's first hit.
func rejectedProviderResponse(err error) *rejectedTranslation {
	switch e := err.(type) {
	case *airouter.ProviderError:
		if e.FinishReason == "length" {
			return errTranslationTruncated
		}
		if e.Code == "empty_response" {
			return errTranslationEmpty
		}
	case interface{ Unwrap() []error }:
		for _, cause := range e.Unwrap() {
			if invalid := rejectedProviderResponse(cause); invalid != nil {
				return invalid
			}
		}
	case interface{ Unwrap() error }:
		return rejectedProviderResponse(e.Unwrap())
	}
	return nil
}

func checkTranslationOutput(result *airouter.ChatResult, input string, maxTokens int) (string, *rejectedTranslation) {
	if result == nil {
		return "", errTranslationEmpty
	}
	if result.FinishReason == "length" || (result.Usage != nil && result.Usage.CompletionTokens >= maxTokens) {
		return "", errTranslationTruncated
	}
	output := unwrapTranslationOutput(result.Content)
	switch {
	case output == "":
		return "", errTranslationEmpty
	case translationEchoesInput(input, output):
		return "", errTranslationEcho
	case !translationLiteralsMatch(input, output):
		return "", errTranslationLiterals
	}
	return output, nil
}

// translationEchoesInput catches "the model did not translate". Whitespace and
// zero-width characters are normalized away on both sides first, because a
// re-indented copy of the input is still the input. As a second net, a pure
// Latin answer to a sentence of three or more Latin words is an echo too: the
// prompt asks for Simplified Chinese, so a translation must contain Han.
func translationEchoesInput(input, output string) bool {
	if normalizeTranslationComparison(input) == normalizeTranslationComparison(output) {
		return true
	}
	return latinWordCount(input) >= 3 && !containsHan(output)
}

func normalizeTranslationComparison(text string) string {
	var b strings.Builder
	b.Grow(len(text))
	for _, r := range text {
		if unicode.IsSpace(r) || isZeroWidthTranslationRune(r) {
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}

func isZeroWidthTranslationRune(r rune) bool {
	switch r {
	case '\u200b', '\u200c', '\u200d', '\u2060', '\ufeff':
		return true
	}
	return false
}

func latinWordCount(text string) int {
	words := 0
	inWord := false
	for _, r := range text {
		if unicode.Is(unicode.Latin, r) {
			if !inWord {
				words++
				inWord = true
			}
			continue
		}
		inWord = false
	}
	return words
}

func containsHan(text string) bool {
	for _, r := range text {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
}

// translationLiteralsMatch keeps the structural literals intact without demanding
// that they stay where they were: translation may reorder links and sentences,
// normalize self-closing tags or pad inline code without breaking anything.
// Each category is compared as a multiset; images also need their alt text back.
func translationLiteralsMatch(input, output string) bool {
	return len(translationImage.FindAllStringIndex(input, -1)) == len(translationImage.FindAllStringIndex(output, -1)) &&
		slices.Equal(translationMultiset(translationURL, input, trimTranslationURL), translationMultiset(translationURL, output, trimTranslationURL)) &&
		slices.Equal(translationMultiset(translationLinkTarget, input, nil), translationMultiset(translationLinkTarget, output, nil)) &&
		slices.Equal(translationMultiset(translationInlineCode, input, trimTranslationCodeFence), translationMultiset(translationInlineCode, output, trimTranslationCodeFence)) &&
		slices.Equal(translationMultiset(translationHTMLTag, input, normalizeTranslationHTMLTag), translationMultiset(translationHTMLTag, output, normalizeTranslationHTMLTag))
}

func translationMultiset(pattern *regexp.Regexp, text string, normalize func(string) string) []string {
	values := pattern.FindAllString(text, -1)
	for i, value := range values {
		if normalize != nil {
			values[i] = normalize(value)
		}
	}
	slices.Sort(values)
	return values
}

func trimTranslationCodeFence(code string) string {
	return strings.Trim(strings.TrimSpace(code), "`")
}

// trimTranslationURL drops sentence punctuation that the URL regexp cannot tell
// apart from the address itself: the same link may end up inside a sentence in
// one side and at its end in the other.
func trimTranslationURL(url string) string {
	return strings.TrimRight(url, ".,;:!?")
}

func normalizeTranslationHTMLTag(tag string) string {
	var b strings.Builder
	b.Grow(len(tag))
	for _, r := range tag {
		if unicode.IsSpace(r) {
			continue
		}
		b.WriteRune(unicode.ToLower(r))
	}
	return strings.ReplaceAll(b.String(), "/>", ">")
}

func articleTranslationSource(article *models.Article) string {
	if strings.TrimSpace(article.FirecrawlContent) != "" {
		return article.FirecrawlContent
	}
	return article.Content
}

const translationBodyPrompt = `把给定的 Markdown 正文片段翻译成简体中文。只翻译自然语言；代码块、行内代码、URL、图片地址和 HTML 标签原样保留。保持段落、标题层级、列表、表格和链接结构。不增删、不解释，不用代码围栏包住整段。只输出译文。`
const translationTitlePrompt = `把给定的标题翻译成简体中文。只输出一行译名，不加引号或解释；保留专有名词、产品名和版本号。`
