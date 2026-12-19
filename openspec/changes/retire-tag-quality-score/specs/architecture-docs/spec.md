## MODIFIED Requirements

### Requirement: backend.md SHALL list all registered schedulers

The `architecture/backend.md` document SHALL list the schedulers registered in `runtime.go`.

#### Scenario: Scheduler list is complete and accurate
- **WHEN** a developer reads the scheduler section
- **THEN** the list SHALL include every scheduler registered in `runtime.go`, including `topic_tag_maintenance`（标签维护）
- **AND** SHALL NOT include `tag_quality_score` (retired by retire-tag-quality-score; `topic_tags.quality_score` is frozen with no consumer), `auto_tag_merge` or `narrative_summary` (not registered in `runtime.go`)
