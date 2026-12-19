# public-read-only-demo

<!-- domain: dev -->

## MODIFIED Requirements

### Requirement: One-command read-only demo launch

The system SHALL provide a self-contained Docker Compose configuration that launches a fully browsable, read-only demo instance with a single command, requiring no external AI credentials, no RSS sources, and no pre-existing data.

#### Scenario: First-time visitor launches the demo

- **WHEN** a user runs `docker compose -f demo/docker-compose.demo.yml up -d --build` on a machine with only Docker installed
- **THEN** the PostgreSQL (pgvector) and syntopica-demo containers start, the schema is auto-created via AutoMigrate + migrations, the sanitized seed data is imported, and `http://localhost:5000` serves the full application within the startup window
- **AND** all four primary pages (home `/`, topic graph `/topics`, tag management `/tags` with detective wall, settings `/settings`) render real-looking content without errors

#### Scenario: Read-only enforcement blocks all mutations

- **WHEN** the demo is launched with `DEMO_READ_ONLY=1`
- **THEN** all non-GET requests to `/api/*` return HTTP 405 with `{"error":"read-only demo"}`
- **AND** no background schedulers run (no RSS refresh, no LLM daily-report generation, no firecrawl crawling)
- **AND** the `/ws` WebSocket endpoint is not registered (frontend degrades silently)
