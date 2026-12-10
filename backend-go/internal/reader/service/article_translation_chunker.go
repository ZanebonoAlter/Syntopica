package service

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

var translationLiterals = regexp.MustCompile("``[^\n]+?``|`[^`\n]+`|" +
	`\]\((?:<[^>\n]+>|(?:\([^()\s]*\)|[^()\s])+)|https?://[^\s<>"'()\[\]。，；！？、]+|</?[A-Za-z][^>]*>`)

var translationImage = regexp.MustCompile(`!\[[^\]\n]*\](?:\(|\[)`)

// Structural literals for the output check (R-5). Kept separate from
// translationLiterals so chunking stays byte-oriented while validation can
// normalize each category.
var (
	translationURL        = regexp.MustCompile(`https?://[^\s<>"'()\[\]。，；！？、]+`)
	translationLinkTarget = regexp.MustCompile(`\]\((?:<[^>\n]+>|(?:\([^()\s]*\)|[^()\s])+)\)?`)
	translationInlineCode = regexp.MustCompile("``[^\n]+?``|`[^`\n]+`")
	translationHTMLTag    = regexp.MustCompile(`</?[A-Za-z][^>]*>`)
)

type translationChunk struct {
	text     string
	verbatim bool
}

// Copy fenced blocks out of band: a single code block can exceed the entire
// model budget, and its bytes must not depend on the translator's response.
func splitTranslationChunks(source string) []translationChunk {
	var chunks []translationChunk
	var fence string
	var start, offset int
	for line := range strings.SplitAfterSeq(source, "\n") {
		marker, rest := translationFence(line)
		if fence == "" && marker != "" {
			chunks = appendTranslationProse(chunks, source[start:offset])
			start, fence = offset, marker
		} else if fence != "" && strings.HasPrefix(marker, fence) && rest == "" {
			end := offset + len(line)
			chunks = append(chunks, translationChunk{text: source[start:end], verbatim: true})
			start, fence = end, ""
		}
		offset += len(line)
	}
	if fence != "" {
		return append(chunks, translationChunk{text: source[start:], verbatim: true})
	}
	return appendTranslationProse(chunks, source[start:])
}

func translationFence(line string) (string, string) {
	line = strings.TrimSpace(line)
	if len(line) < 3 || (line[0] != '`' && line[0] != '~') {
		return "", ""
	}
	i := 1
	for i < len(line) && line[i] == line[0] {
		i++
	}
	if i < 3 || (line[0] == '`' && strings.ContainsRune(line[i:], '`')) {
		return "", ""
	}
	return line[:i], strings.TrimSpace(line[i:])
}

func appendTranslationProse(chunks []translationChunk, text string) []translationChunk {
	if text == "" {
		return chunks
	}
	literals := translationLiterals.FindAllStringIndex(text, -1)
	for start := 0; start < len(text); {
		cut := start + translationProseCut(text[start:])
		for len(literals) > 0 && literals[0][1] <= cut {
			literals = literals[1:]
		}
		verbatim := false
		if len(literals) > 0 && literals[0][0] < cut {
			if literals[0][0] == start {
				cut, verbatim = literals[0][1], true
				literals = literals[1:]
			} else {
				cut = literals[0][0]
			}
		}
		// A segment with no prose left after its literals (image-only line,
		// version list, emoji) is data: keep it byte-identical instead of
		// sending it to the model, which can only echo it back.
		if !verbatim && !hasTranslationProse(text[start:cut]) {
			verbatim = true
		}
		chunks = append(chunks, translationChunk{text: text[start:cut], verbatim: verbatim})
		start = cut
	}
	return chunks
}

// Prefer a paragraph break. For oversized paragraphs fall back to a line or
// word boundary, retaining the original separator (no extra paragraphs inside
// long tables/lists). The caller adjusts the cut when it intersects a literal.
func translationProseCut(text string) int {
	var end, space, line, paragraph, runes int
	lineHasText := false
	for i, r := range text {
		if runes == translationChunkMaxRunes {
			end = i
			break
		}
		runes++
		if !unicode.IsSpace(r) {
			lineHasText = true
			continue
		}
		space = i + utf8.RuneLen(r)
		if r == '\n' {
			if !lineHasText {
				paragraph = space
			}
			line, lineHasText = space, false
		}
	}
	if end == 0 {
		return len(text)
	}
	cut := end
	switch {
	case paragraph > 0 && strings.TrimSpace(text[:paragraph]) != "":
		cut = paragraph
	case line >= end/2:
		cut = line
	case space >= end/2:
		cut = space
	}
	return cut
}

func preserveTranslationWhitespace(source, translated string) string {
	left := strings.TrimLeftFunc(source, unicode.IsSpace)
	right := strings.TrimRightFunc(left, unicode.IsSpace)
	return source[:len(source)-len(left)] + translated + left[len(right):]
}

// hasTranslationProse reports whether a segment still carries natural language
// to translate once its literals (URLs, images, inline code, HTML tags) are
// removed. A segment that is already mostly Chinese is not prose for our
// purpose: sending it to the model can only produce an echo and fail the whole
// article. Three letters is the floor; punctuation, digits and emoji are never
// prose.
func hasTranslationProse(text string) bool {
	const minLetters = 3
	text = translationLiterals.ReplaceAllString(text, "")
	if mostlyChineseTranslationSource(text) {
		return false
	}
	letters := 0
	for _, r := range text {
		if unicode.IsLetter(r) {
			letters++
			if letters >= minLetters {
				return true
			}
		}
	}
	return false
}

// mostlyChineseTranslationSource decides whether translating is pointless. Kana
// and Hangul are evidence against Chinese even when Han characters dominate, so
// Japanese / Korean articles are not skipped as already-Chinese.
func mostlyChineseTranslationSource(text string) bool {
	var han, latin, kana, hangul int
	for _, r := range text {
		switch {
		case unicode.Is(unicode.Han, r):
			han++
		case unicode.Is(unicode.Latin, r):
			latin++
		case unicode.Is(unicode.Hiragana, r), unicode.Is(unicode.Katakana, r):
			kana++
		case unicode.Is(unicode.Hangul, r):
			hangul++
		}
	}
	if kana > 0 || hangul > 0 {
		return false
	}
	return han > 0 && han >= latin
}

// Unwrap only a single outer fence, not a code block followed by other Markdown.
func unwrapTranslationOutput(text string) string {
	text = strings.TrimSpace(text)
	first, body, ok := strings.Cut(text, "\n")
	marker, _ := translationFence(first)
	if !ok || marker == "" {
		return text
	}
	var offset int
	for part := range strings.SplitAfterSeq(body, "\n") {
		end, rest := translationFence(part)
		if strings.HasPrefix(end, marker) && rest == "" {
			if offset+len(part) == len(body) {
				return strings.TrimSpace(body[:offset])
			}
			return text
		}
		offset += len(part)
	}
	return text
}
