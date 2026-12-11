package repository

import (
	"context"
	"fmt"
	"slices"
	"time"
)

const sectionTagObservationBatchSize = 500

// WrittenSectionTags counts occurrences in the newly written cluster_tag_ids snapshots.
type WrittenSectionTags struct {
	References int
	Dangling   int
}

func (r *TopicGraphRepository) ObserveWrittenSectionTags(ctx context.Context, sections []DailyReportSection) (WrittenSectionTags, error) {
	repo := r.withContext(ctx)
	occurrences := make(map[uint]int)
	var counts WrittenSectionTags
	for _, section := range sections {
		for _, id := range jsonUintIDs(section.ClusterTagIDs) {
			occurrences[id]++
			counts.References++
		}
	}
	ids := make([]uint, 0, len(occurrences))
	for id := range occurrences {
		ids = append(ids, id)
	}
	for batch := range slices.Chunk(ids, sectionTagObservationBatchSize) {
		live, err := repo.existingTagIDs(batch)
		if err != nil {
			return WrittenSectionTags{}, err
		}
		for _, id := range batch {
			if !live[id] {
				counts.Dangling += occurrences[id]
			}
		}
	}
	return counts, nil
}

// SectionTagCoverage summarizes present-day evidence without deciding lane membership.
type SectionTagCoverage struct {
	Referenced    int
	Determinable  int
	EffectiveTags int
}

func (r *TopicGraphRepository) ObserveSectionTagCoverage(ctx context.Context, sections []DailyReportSection, threadBatches [][]DailyReportThread) (SectionTagCoverage, error) {
	var counts SectionTagCoverage
	ids := make([]uint, 0, len(sections))
	for i, section := range sections {
		ids = append(ids, section.ID)
		referenced := len(jsonUintIDs(section.ClusterTagIDs)) > 0
		if !referenced && i < len(threadBatches) {
			referenced = slices.ContainsFunc(threadBatches[i], func(thread DailyReportThread) bool {
				return len(jsonUintIDs(thread.TagIDs)) > 0
			})
		}
		if referenced {
			counts.Referenced++
		}
	}
	valid, err := r.withContext(ctx).ResolveSectionValidTagIDs(ids)
	if err != nil {
		return SectionTagCoverage{}, err
	}
	for _, tags := range valid {
		if len(tags) > 0 {
			counts.Determinable++
			counts.EffectiveTags += len(tags)
		}
	}
	return counts, nil
}

func (r *TopicGraphRepository) CountRecentZeroTagSections(ctx context.Context, today time.Time) (zero, referenced int, err error) {
	repo := r.withContext(ctx)
	today = NormalizeReportDate(today)
	var ids []uint
	if err := repo.db.Model(&DailyReportSection{}).
		Joins("JOIN board_daily_reports r ON r.id = daily_report_sections.report_id").
		Where("r.period_date BETWEEN ? AND ?", today.AddDate(0, 0, -6).Format(time.DateOnly), today.Format(time.DateOnly)).
		Where(`(CASE WHEN jsonb_typeof(cluster_tag_ids) = 'array' THEN jsonb_array_length(cluster_tag_ids) > 0 ELSE false END
			OR EXISTS (SELECT 1 FROM daily_report_threads t WHERE t.section_id = daily_report_sections.id
				AND CASE WHEN jsonb_typeof(t.tag_ids) = 'array' THEN jsonb_array_length(t.tag_ids) > 0 ELSE false END))`).
		Pluck("daily_report_sections.id", &ids).Error; err != nil {
		return 0, 0, fmt.Errorf("load recent sections with tag references: %w", err)
	}
	for batch := range slices.Chunk(ids, sectionTagObservationBatchSize) {
		valid, err := repo.ResolveSectionValidTagIDs(batch)
		if err != nil {
			return 0, 0, err
		}
		for _, id := range batch {
			if len(valid[id]) == 0 {
				zero++
			}
		}
	}
	return zero, len(ids), nil
}
