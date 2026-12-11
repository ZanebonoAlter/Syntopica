package service

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

// ============================================================================
// 翻译分段包级测试（add-feed-auto-translate R-1 / R-4）
// ============================================================================

// 围栏代码块整块直通，一个字都不送模型。
func TestSplitTranslationChunksKeepsFencesWhole(t *testing.T) {
	source := strings.Join([]string{
		"Install it first.",
		"",
		"```go",
		"func main() {",
		"\tfmt.Println(\"hello world, this is a long line of code that a translator must not touch\")",
		"}",
		"```",
		"",
		"Then run the command.",
	}, "\n")

	chunks := splitTranslationChunks(source)

	var fenced []translationChunk
	var rebuilt strings.Builder
	for _, chunk := range chunks {
		rebuilt.WriteString(chunk.text)
		if strings.HasPrefix(strings.TrimSpace(chunk.text), "```") {
			fenced = append(fenced, chunk)
		}
	}
	require.Equal(t, source, rebuilt.String(), "分段必须能原样拼回源文")
	require.Len(t, fenced, 1, "围栏代码块必须独占一段")
	require.True(t, fenced[0].verbatim, "围栏代码块不得送模型")
	require.Contains(t, fenced[0].text, "fmt.Println")
	require.Contains(t, fenced[0].text, "```", "围栏标记必须跟着代码块一起直通")

	for _, chunk := range chunks {
		if chunk.verbatim {
			continue
		}
		require.NotContains(t, chunk.text, "```", "可翻译段里不得出现围栏标记")
	}
}

// 未闭合的围栏整段直通，不拆半截。
func TestSplitTranslationChunksKeepsUnclosedFence(t *testing.T) {
	source := "Intro text.\n\n```go\nfunc main() {\n}\n"

	chunks := splitTranslationChunks(source)

	require.Equal(t, source, rebuildTranslationChunks(chunks))
	require.True(t, chunks[len(chunks)-1].verbatim, "未闭合围栏整段直通")
	require.Contains(t, chunks[len(chunks)-1].text, "func main()")
}

// 超长段落：每段 ≤ 3000 runes，且能无损拼回。
func TestSplitTranslationChunksCapsRunes(t *testing.T) {
	paragraph := strings.Repeat("Export the report and review the changes. ", 400)
	source := paragraph + "\n\n" + paragraph

	chunks := splitTranslationChunks(source)

	require.Greater(t, len(chunks), 1, "超长正文必须被拆段")
	require.Equal(t, source, rebuildTranslationChunks(chunks))
	for i, chunk := range chunks {
		require.LessOrEqual(t, len([]rune(chunk.text)), translationChunkMaxRunes,
			"第 %d 段超过 %d runes", i+1, translationChunkMaxRunes)
	}
}

// 没有可翻自然语言的段（纯图片 / 版本号列表 / 表情）标 verbatim、不送模型（R-4）。
func TestSplitTranslationChunksMarksNonProseVerbatim(t *testing.T) {
	cases := []struct {
		name   string
		source string
	}{
		{name: "纯图片", source: "![](https://example.com/a.png)"},
		{name: "版本号与日期列表", source: "## v1.2.3\n\n- 2026-01-01\n- ✅"},
		{name: "表情与标点", source: "🎉🎉🎉 --- !!!"},
		{name: "只有链接", source: "https://example.com/releases"},
		{name: "只有 HTML 标签", source: "<br/><hr />"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			chunks := splitTranslationChunks(tc.source)

			require.Equal(t, tc.source, rebuildTranslationChunks(chunks))
			for _, chunk := range chunks {
				require.True(t, chunk.verbatim, "无可译自然语言的段必须直通：%q", chunk.text)
			}
		})
	}
}

// 有自然语言的段照常送模型。
func TestSplitTranslationChunksKeepsProseTranslatable(t *testing.T) {
	cases := []string{
		"The release adds a new export button.",
		"See the release notes for details.",
		"2026-01-01 shipped a fix for the export bug.",
	}
	for _, source := range cases {
		t.Run(source, func(t *testing.T) {
			chunks := splitTranslationChunks(source)

			require.Equal(t, source, rebuildTranslationChunks(chunks))
			var prose int
			for _, chunk := range chunks {
				if !chunk.verbatim && strings.TrimSpace(chunk.text) != "" {
					prose++
				}
			}
			require.Greater(t, prose, 0, "可译自然语言不得被标成直通")
		})
	}
}

func rebuildTranslationChunks(chunks []translationChunk) string {
	var b strings.Builder
	for _, chunk := range chunks {
		b.WriteString(chunk.text)
	}
	return b.String()
}
