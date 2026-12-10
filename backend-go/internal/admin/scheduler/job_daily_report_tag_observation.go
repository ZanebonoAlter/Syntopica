package scheduler

import (
	"context"
	"time"

	"syntopica-backend/internal/platform/logging"
	dailyreport "syntopica-backend/internal/topicgraph"
)

type dailyReportWrittenTags struct {
	complete bool
	dailyreport.WrittenSectionTags
}

func (w *dailyReportWrittenTags) add(counts *dailyreport.WrittenSectionTags) {
	if counts == nil {
		w.complete = false
		return
	}
	w.References += counts.References
	w.Dangling += counts.Dangling
}

func observeDailyReportTagRates(ctx context.Context, today time.Time, written dailyReportWrittenTags, result map[string]interface{}) {
	if written.complete && written.References > 0 {
		result["write_dangling_rate"] = float64(written.Dangling) / float64(written.References)
	}

	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	zero, referenced, err := dailyreport.Repo.CountRecentZeroTagSections(ctx, today)
	if err != nil {
		logging.Warnf("daily-report: seven-day tag observation missing: %v", err)
		return
	}
	if referenced > 0 {
		result["zero_tag_rate_7d"] = float64(zero) / float64(referenced)
	}
}
