## MODIFIED Requirements

### Requirement: DATA_LIFECYCLE.md SHALL NOT reference removed schedulers

The `database/DATA_LIFECYCLE.md` document SHALL describe data flows using schedulers that are actually registered in `runtime.go`.

#### Scenario: No AutoTagMerge scheduler references

- **WHEN** a developer reads the tag merge data flow diagram
- **THEN** the document SHALL NOT reference an `AutoTagMerge` scheduler running at 3600s (not registered in `runtime.go`)
- **AND** SHALL align the merge flow with the actual mechanisms (manual `HardMergeTags`; `topic_tags.quality_score` 不再重算、列冻结；`feed_count` 由 `topic_tag_maintenance` 每小时对账且只写变化行)

#### Scenario: No narrative_summary / NarrativeSummaryScheduler references

- **WHEN** a developer reads the narrative / ai_call_logs data flow
- **THEN** the document SHALL NOT reference `narrative_summary` as a capability/scheduler or `NarrativeSummaryScheduler` (not registered in `runtime.go`)
- **AND** SHALL align the narrative flow with the actual current schedulers registered in `runtime.go` (e.g. `daily_report`)
