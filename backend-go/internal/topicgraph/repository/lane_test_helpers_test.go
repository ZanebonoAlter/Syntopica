package repository

// Shared test helpers for lane-dynamics / lane-snapshot integration tests.
// Extracted from the retired topic-landscape test file (overview-lane-dynamics
// tasks 4.x: the view is gone, the seeding helpers live on).

import (
	"testing"

	"gorm.io/gorm"
)

// assignSection links a section to a topic (mirrors the assignment write that
// production performs inside SaveReport).
func assignSection(t *testing.T, db *gorm.DB, sectionID, topicID uint) {
	t.Helper()
	if err := db.Model(&DailyReportSection{}).
		Where("id = ?", sectionID).
		Update("persistent_topic_id", topicID).Error; err != nil {
		t.Fatalf("assign section %d to topic %d: %v", sectionID, topicID, err)
	}
}
