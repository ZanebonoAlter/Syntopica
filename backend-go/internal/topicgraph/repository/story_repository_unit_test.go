package repository

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// fakeNonPostgresDialector satisfies gorm.Dialector without opening a database:
// the dialect guard in RecallStoryCandidates reads only Name() before returning,
// so no SQL is ever issued against this handle.
type fakeNonPostgresDialector struct {
	gorm.Dialector
	name string
}

func (f fakeNonPostgresDialector) Name() string { return f.name }

// TestRecallStoryCandidatesSkipsNonPostgresDialect pins the dialect guard
// (原 TestRecallStoryCandidatesSQLiteReturnsNilForCallerFallback): on a non-postgres
// handle the pgvector recall degrades to the list path by contract — nil, nil —
// instead of handing a SQL error to callers. No database involved: the guard
// returns before any query runs, so this stays a -short-safe unit test.
func TestRecallStoryCandidatesSkipsNonPostgresDialect(t *testing.T) {
	db := &gorm.DB{Config: &gorm.Config{
		Dialector: fakeNonPostgresDialector{name: "sqlite"},
	}}
	repo := NewTopicGraphRepository(db)

	cands, err := repo.RecallStoryCandidates(1, "[0.1,0.2]", time.Now().AddDate(0, 0, -14), 10)
	require.NoError(t, err)
	require.Empty(t, cands, "non-postgres handle degrades to the list path by contract")
}
