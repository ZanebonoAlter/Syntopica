package repository

import (
	"slices"
	"testing"
)

func TestLaneTermLiteralPatterns(t *testing.T) {
	for _, tc := range []struct {
		name, term, text  string
		subjects, aliases []string
		want              []string
		hit               bool
	}{
		{"normalizes term and matches case insensitively", " DeepSeek ", "deEPSEEK Flash", nil, nil, []string{"deepseek"}, true},
		{"ignores aliases without a subject term", "DeepSeek", "dsh-market-pro", nil, []string{"DSH"}, []string{"deepseek"}, false},
		{"ignores aliases for a different subject term", "黎巴嫩", "内塔尼亚胡讲话", []string{"以色列"}, []string{"内塔尼亚胡"}, []string{"黎巴嫩"}, false},
		{"normalizes same-name subject and aliases", " DeepSeek ", "DSH-market-pro", []string{"模型", " dEEpSeek "}, []string{" 深度求索 ", " Dsh ", " "}, []string{"deepseek", "深度求索", "dsh"}, true},
		{"does not include other subject terms", "DeepSeek", "模型发布", []string{"DeepSeek", "模型"}, nil, []string{"deepseek"}, false},
		{"blank term cannot match everything", " ", "DSH", []string{" "}, []string{"DSH"}, nil, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			patterns := LaneTermLiteralPatterns(BoardPersistentTopic{SubjectTerms: tc.subjects, SubjectAliases: tc.aliases}, tc.term)
			if !slices.Equal(tc.want, patterns) {
				t.Fatalf("patterns = %q, want %q", patterns, tc.want)
			}
			if got := MatchesLaneTermLiteral(tc.text, patterns); got != tc.hit {
				t.Errorf("MatchesLaneTermLiteral(%q, %q) = %t, want %t", tc.text, patterns, got, tc.hit)
			}
		})
	}
}
