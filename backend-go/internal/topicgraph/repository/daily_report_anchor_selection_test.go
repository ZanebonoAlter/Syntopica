package repository

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestValidateAnchorSectionVectors(t *testing.T) {
	const boardID = uint(10)
	rows := []anchorSectionRow{
		{ID: 1, BoardID: boardID, Embedding: "[1,0,0]"}, // current topic member
		{ID: 2, BoardID: boardID, Embedding: "[0,1,0]"}, // same-board non-member
		{ID: 3, BoardID: 20, Embedding: "[0,0,1]"},
		{ID: 4, BoardID: boardID},
		{ID: 5, BoardID: boardID, Embedding: "[1,0]"},
	}
	for _, tc := range []struct {
		name   string
		id     uint
		reason string
	}{
		{"current member", 1, ""},
		{"same-board non-member", 2, ""},
		{"cross-board", 3, "other_board"},
		{"missing embedding", 4, "no_embedding"},
		{"dimension mismatch", 5, "dim_mismatch"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ids := dedupeSectionIDs([]uint{1, tc.id})
			samples, dropped, rejected, err := validateAnchorSectionVectors(boardID, append([]uint{99}, ids...), rows)
			if tc.reason == "other_board" {
				var selectionErr *AnchorSelectionError
				require.ErrorAs(t, err, &selectionErr)
				assert.Equal(t, tc.id, selectionErr.SectionID)
				assert.Equal(t, tc.reason, selectionErr.Reason)
				assert.Nil(t, samples)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, []uint{99}, dropped)
			if tc.reason != "" {
				require.Len(t, rejected, 1)
				assert.Equal(t, tc.id, rejected[0].SectionID)
				assert.Equal(t, tc.reason, rejected[0].Reason)
				require.Len(t, samples, 1)
				assert.EqualValues(t, 1, samples[0].id)
				return
			}
			assert.Empty(t, rejected)
			require.Len(t, samples, len(ids))
			assert.Equal(t, tc.id, samples[len(samples)-1].id)
		})
	}
}
