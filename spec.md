# Maxer — Product and Technical Specification

**Status:** Phase 1 and Phase 2 implementation and CI checks are complete. Phase 3 implementation and CI checks are complete; local headed-browser and employer-specific acceptance remain open.  
**Version:** 2.1  
**Last updated:** 2026-11-10  
**Product:** Local-first job discovery and application assistant  
**Initial user model:** Single user  
**Initial search area:** Minneapolis–Saint Paul, Minnesota metro (configurable)

## 1. Product overview

Maxer helps one user find suitable, currently advertised jobs, evaluate them against personal preferences, organize applications, and reduce repetitive application work. It combines permitted job-source integrations, manual job capture, transparent matching, an application tracker, and later document and browser assistance.

The initial objective is to help the user identify **stable, direct-hire, entry-level full-time or part-time work** with low qualification barriers. Roles that accept a high school diploma or GED, require little or no experience, or provide training should be prioritized when other preferences are comparable.

Maxer is a decision-support and workflow tool. It does not guarantee that a job is open, that an employer is legitimate, or that an application will succeed. It must never represent the user to an employer or submit an application without a deliberate, informed user action.

## 2. Product principles

1. **Useful results over inflated result counts.** Do not show weak or duplicate matches just to fill a list.
2. **Stable employment by default.** Prefer regular employee positions over temporary staffing, day labor, gig work, and short-term contracts.
3. **Truthful matching.** Never invent qualifications, employment history, compensation, job status, or employer information.
4. **Explainability.** Every match score and exclusion must be understandable.
5. **Source transparency.** Show where a listing came from, when it was retrieved, and whether its current status was verified.
6. **User control.** The user reviews and approves materials and any action that sends information outside Maxer.
7. **Local-first privacy.** Keep personal data on the user's device by default; disclose and obtain consent before sending it to an external service.
8. **Small, maintainable system.** Avoid unnecessary services, infrastructure, abstractions, or dependencies.

## 3. Goals

- Search a configurable set of permitted job sources.
- Support user-configured employer career boards and manual job capture.
- Normalize, deduplicate, filter, and rank listings.
- Prioritize relevant entry-level and low-barrier roles.
- Show job details, source attribution, freshness, unknown information, and reasons for matching.
- Save, dismiss, revisit, and organize jobs.
- Track applications, follow-ups, interviews, and outcomes.
- Run scheduled refreshes reliably across application restarts.
- Add truthful resume and cover-letter assistance in a later phase.
- Add permitted, user-visible browser assistance in a later phase.

## 4. Non-goals and prohibited behavior

Maxer will not:

- Guarantee interviews, hiring, job availability, or employer legitimacy.
- Submit applications, accept offers, schedule interviews, or contact employers without explicit user approval at the point of action.
- Automatically submit applications in the background. The final submission remains a user-controlled action.
- Bypass CAPTCHAs, MFA, bot detection, access controls, paywalls, robots restrictions, or provider rate limits.
- Use stealth browser plugins or disguise automation as a human.
- Scrape a website when its terms prohibit automated access.
- Store employer passwords or extract/reuse browser cookies outside the user's chosen browser session.
- Fabricate or embellish experience, skills, credentials, references, availability, screening answers, or legal declarations.
- Rank or exclude jobs using protected characteristics.
- Send resumes or other personal information to an AI provider without explicit, informed configuration and consent.
- Depend on Redis, Kubernetes, microservices, or a hosted database for the initial single-user release.

## 5. Initial user profile and search defaults

All preferences below are defaults and must be editable through the UI.

| Setting | Initial default |
|---|---|
| Location | Minneapolis–Saint Paul metro, Minnesota |
| Radius | User-configurable; initial value should be confirmed in onboarding |
| Employment type | Full-time and part-time |
| Employment relationship | Direct-hire employee preferred |
| Seniority | Entry-level, trainee, junior, or no-experience-required |
| Education | High school diploma/GED acceptable; do not require a degree |
| Experience | No experience required or limited experience preferred |
| Stability | Ongoing/regular positions preferred |
| Temporary staffing | Excluded by default |
| Contract / gig / seasonal | Excluded by default; user may enable |
| Work arrangement | On-site and hybrid; remote can be enabled |
| Minimum pay | Not assumed; ask the user during setup or leave unset |
| Schedule | Any schedule until the user narrows it |
| Pay disclosure | Do not reject solely because pay is undisclosed; label it clearly |

Maxer must not silently infer a minimum salary, exact commute radius, shift preference, or transportation constraint. These are explicit onboarding choices.

### 5.1 Profile data

The profile may contain:

- Name and contact details.
- General location or ZIP code. An exact residential address is not required for job discovery.
- Resume file and confirmed structured work history.
- Education, skills, certifications, and languages.
- Desired hours, availability, and shift preferences.
- Optional commute and transportation preferences.

Collect work authorization, demographic, background-check, or other sensitive answers only when a specific user-selected application requires them. Explain why each is requested. Do not use protected-characteristic information for ranking.

## 6. Product scope and workflows

### 6.1 First launch

1. The user opens Maxer on the local machine.
2. On first run, the user initializes the local owner account and unlock credential.
3. The user sets a general search location and editable employment preferences.
4. The user may add employer career-board identifiers, add a manual job, or import a supported file in a later phase.
5. Maxer explains which sources are configured and which are not available.
6. The user runs the first search and reviews results.

### 6.2 Job discovery

1. A user starts a search or a persisted scheduled search becomes due.
2. The search worker loads enabled source configurations.
3. Each source adapter retrieves listings within its supported API and rate limits.
4. Results are validated and normalized into Maxer's internal job format.
5. Duplicate source records are associated with one canonical job where confidence is sufficient.
6. Hard filters are applied before ranking.
7. Eligible jobs are scored and accompanied by positive match reasons, concerns, and missing information.
8. Results are saved and displayed with source, retrieval time, source-provided dates, and verification status.
9. One source failing must not discard results from other sources.

### 6.3 Job review

A job detail screen should show, when available:

- Title, employer, and employer career page.
- Work location and approximate distance from the selected search point, if reliable coordinates are available.
- Full-time/part-time, employment relationship, and work arrangement.
- Pay range, currency, and pay period.
- Schedule/shift information.
- Experience and education requirements.
- Training availability.
- A concise day-to-day summary.
- Original posting/update date when supplied by the source.
- First-seen and last-checked times.
- Source name, original listing URL, and apply URL.
- Match score, positive reasons, concerns, and unknown fields.

Unknown is not equivalent to negative. For example, undisclosed pay is not proof of low pay, and an unconfirmed employment relationship is not proof that a job is temporary.

### 6.4 Save and disposition

The user can save, hide/dismiss, reopen, mark as previously seen, and mark as applied. A hidden job should remain recoverable. The same canonical job should not appear multiple times merely because multiple sources list it.

### 6.5 Application tracking

Each application can store:

- Job and employer reference.
- Status and status history.
- Date applied.
- Follow-up date.
- Contact name and contact details, if provided by the user.
- Interview schedule/details.
- Notes and outcome.
- Related documents and user-confirmed submission evidence.

Initial statuses:

- Saved
- Preparing
- Ready to apply
- Applied
- Assessment requested
- Interview requested
- Interview scheduled
- Offer received
- Rejected
- Withdrawn
- Closed / no response

Duplicate application records for one user and one canonical job must be prevented unless the user deliberately chooses to create a separate application attempt.

### 6.6 Resume and application preparation (later phase)

1. The user imports a PDF or DOCX resume. Uploads require an authenticated owner session, are checked against file signatures and container structure, limited to 10 MiB per file and 50 MiB total, and stored unchanged with generated filenames in a private directory outside the web root. The user can download or permanently delete each file.
2. Maxer extracts candidate fields locally where practical.
3. The user corrects and confirms the extracted profile.
4. The user selects a job and requests tailored document assistance.
5. Suggestions may use only confirmed profile facts. Missing facts must be highlighted for user completion.
6. Generated documents are saved as separate versions; the original remains unchanged.
7. The user reviews and exports the final document.

Any optional AI provider integration must be disabled until configured. Before sending profile or resume content externally, Maxer must show what data will be sent, to which provider, and for what purpose, and obtain explicit consent.

### 6.7 Browser assistance (later phase)

Browser assistance is user-triggered, visible, and limited to workflows permitted by the target site. It may help open the application, navigate fields, and fill confirmed non-sensitive information. It must not bypass anti-automation protections or invent answers. Legal declarations, eligibility attestations, demographic questions, and background-check questions require the user to answer and confirm them. The user performs the final submit action.

## 7. Job source strategy

### 7.1 Source integration rules

Every source adapter must document:

- Official API/feed or documented access method.
- Terms and permitted use.
- Whether search is global or limited to a specific employer board.
- Required configuration/credentials.
- Supported filters and returned fields.
- Attribution requirements, rate limits, and refresh limits.
- Timeout, retry, and error behavior.

Use official APIs, licensed feeds, or employer-provided public career endpoints. Do not assume that public visibility permits arbitrary scraping or automated application submission.

### 7.2 Initial integrations

**Greenhouse public Job Board API:** supports public GET access to job board data without authentication. It retrieves jobs for a specific employer board token; it is not a cross-employer job search index. See [Greenhouse Job Board API](https://docs.greenhouse.io/job-board).

**Lever Postings API:** provides published postings for a particular employer site and documents global/EU endpoints. It does not provide a universal full-text search across all open jobs. See [Lever Postings API](https://github.com/lever/postings-api).

For the MVP, these integrations require the user to configure known employer board identifiers. Maxer may provide a simple registry editor; it must not imply that every local employer is covered.

### 7.3 Additional sources

A broad job aggregator may be added only after an API/feed has been selected and its licensing, terms, rate limits, attribution, and data retention requirements have been reviewed. Provider keys must be supplied by the user and stored outside source control. Do not build a connector around undocumented private endpoints.

### 7.4 Manual capture

The MVP must support manually adding a job with title, employer, location, job URL, optional pay/type/schedule, notes, and capture date. For the MVP, an arbitrary URL is stored and opened by the user's browser; Maxer must not fetch arbitrary user-provided URLs server-side. This avoids unnecessary server-side request forgery exposure.

## 8. Functional requirements

### 8.1 Accounts and preferences

- **FR-001:** Support one local owner account for the initial release.
- **FR-002:** Require an owner unlock credential before accessing profile, documents, and applications.
- **FR-003:** Allow profile and search preferences to be viewed, edited, exported, and deleted.
- **FR-004:** Store only profile fields necessary for the enabled workflows.
- **FR-005:** Provide a first-run setup and a clear local data directory location.

### 8.2 Search and connectors

- **FR-010:** Support independently configured source adapters.
- **FR-011:** Provide Greenhouse and Lever employer-board connectors when configured.
- **FR-012:** Support manual job creation and manual job URLs.
- **FR-013:** Preserve original listing URLs and source attribution.
- **FR-014:** Store source retrieval time separately from source-provided posting/update times.
- **FR-015:** Support on-demand and persisted scheduled searches.
- **FR-016:** Show source health, last successful retrieval, and per-source errors.
- **FR-019:** Persist every attempted source fetch with its outcome, start/completion times, duration, returned-posting count, and bounded error details. Preserve the complete history until its source is removed or the workspace is deleted, and make older events pageable.
- **FR-017:** Continue a search when one or more sources fail.
- **FR-018:** Enforce source-specific request timeouts, rate limits, and retry policies.

### 8.3 Normalization and deduplication

- **FR-020:** Normalize job title, employer, location, employment type, work arrangement, pay, schedule, and dates when source data is available.
- **FR-021:** Keep raw source metadata to the minimum needed for troubleshooting and revalidation.
- **FR-022:** Detect duplicates using source identifiers, normalized employer/title/location, and application URLs.
- **FR-023:** Preserve all source records attached to a canonical job.
- **FR-024:** Avoid merging uncertain matches automatically; show them as possible duplicates for review.

### 8.4 Filtering and ranking

- **FR-030:** Implement hard filters for user-selected location, radius, employment type, work arrangement, excluded employers/industries, and keywords.
- **FR-031:** Implement preferences for entry-level fit, experience, education, pay, schedule, direct-hire confidence, and training.
- **FR-032:** Exclude configured categories such as temporary staffing, gig, commission-only, unpaid, and independent-contractor jobs by default only when reliably identified.
- **FR-033:** Treat unknown values as unknown, not as a confirmed match or violation.
- **FR-034:** Allow the user to override default inclusion/exclusion preferences.
- **FR-035:** Rank eligible jobs with an explainable 0–100 score.
- **FR-036:** A high score must never override a hard exclusion.
- **FR-037:** Recalculate affected scores when preferences change.
- **FR-038:** Allow user feedback on relevance without silently changing hard filters.

Initial ranking weights (configurable):

| Signal | Weight |
|---|---:|
| Entry-level / no-experience fit | 20 |
| Direct-hire and ongoing-employment confidence | 20 |
| Location and commute fit | 15 |
| Education and qualification fit | 15 |
| Employment type and schedule fit | 10 |
| Pay disclosure and fit | 10 |
| Listing freshness and source confidence | 10 |
| **Total** | **100** |

For minimum-pay filtering, the initial supported comparison is confirmed USD hourly ranges from Greenhouse. Exclude a listing only when the maximum of its confirmed hourly range is below the user's minimum. A range that overlaps the minimum, an unsupported pay period or currency, or undisclosed pay remains eligible. Award the full pay-fit weight when the confirmed range minimum meets or exceeds the user's minimum; use a neutral pay score when the range is overlapping or unknown.

For geographic filtering, use the offline 2025 U.S. Census ZCTA internal points for ZIP/ZIP+4 values and 2025 Minnesota incorporated-place internal points for recognized Minnesota city/state locations. Calculate great-circle (straight-line) miles between the search ZIP or supported city origin and a recognized job-location point. Exclude only when both points resolve and the distance exceeds the configured radius. A metro-area label without a ZIP does not define a unique center; the preferences UI instructs the user to enter a ZIP to enable radius filtering rather than inventing a centroid. Unknown or unsupported locations remain eligible and receive a neutral location score. Display approximate straight-line distance, never driving distance.

The score must be stored with its breakdown and scoring version. Missing information may reduce confidence but must not be represented as evidence of a poor employer.

### 8.5 Listing freshness

- **FR-040:** Track first-seen, last-seen, and last-verified times.
- **FR-041:** Distinguish active, stale, closed, and unknown status.
- **FR-042:** Recheck a posting before application preparation when the source supports revalidation.
- **FR-043:** Never label a listing currently open solely because it appeared in an old search result.
- **FR-044:** Show the source-provided publication date separately from Maxer's retrieval date.

### 8.6 Applications

- **FR-050:** Create and update an application record linked to a canonical job.
- **FR-051:** Support the defined application statuses and status history.
- **FR-052:** Support user-entered follow-up dates, interview details, contacts, and notes.
- **FR-053:** Prevent accidental duplicate applications.
- **FR-054:** Record submission as confirmed only when the user confirms it or verifiable evidence is available.
- **FR-055:** Never contact employers or submit forms without explicit approval for that action.

### 8.7 Documents (Phase 2)

- **FR-060:** Import PDF and DOCX resumes with size and content validation.
- **FR-061:** Preserve the original upload unchanged.
- **FR-062:** Present extracted profile details for user correction and confirmation.
- **FR-063:** Generate tailored suggestions from confirmed facts only.
- **FR-064:** Version generated documents and keep them separate from originals.
- **FR-065:** Export reviewed documents to PDF and DOCX.

### 8.8 Browser assistance (Phase 3)

- **FR-070:** Use a visible, user-initiated Playwright workflow only where permitted.
- **FR-071:** Do not use stealth plugins or bypass access controls.
- **FR-072:** Require user input for screening questions and legal declarations.
- **FR-073:** Show employer, role, answers, and attachments before the final action.
- **FR-074:** Leave final submission to the user.

### 8.9 Notifications and dashboard

- **FR-080:** Provide dashboard summaries for new matches, saved jobs, active applications, and upcoming follow-ups.
- **FR-081:** Provide in-app notices for new high-match listings and source failures.
- **FR-082:** Suppress unchanged repeat notifications by comparing stable job/source identifiers and prior seen state.
- **FR-083:** Support configurable notification thresholds and quiet hours.
- **FR-084:** Allow scheduled searches to be paused without deleting their preferences.

## 9. Technology decisions

### 9.1 Application stack

| Layer | Decision | Reason |
|---|---|---|
| Runtime | Node.js 26 LTS | Current LTS line at project foundation date |
| Language | TypeScript, strict mode | Shared types across UI, server, and worker |
| Full-stack framework | SvelteKit + Svelte 5 | One application with server routes and modern UI |
| Deployment | `@sveltejs/adapter-node` | Run as a standard Node server locally |
| Styling | Tailwind CSS 4 | Utility-first styling with a small setup |
| Database | SQLite | Local-first, no external database service |
| ORM/migrations | Drizzle ORM + Drizzle Kit | Typed schema and controlled migrations |
| SQLite driver | `better-sqlite3` | Mature local SQLite driver with WAL support |
| Validation | Zod | Validate API inputs, configuration, and source payloads |
| Package manager | npm | Avoid workspace/tooling overhead for one application |
| Unit/integration tests | Vitest | Fast TypeScript test runner |
| Browser/E2E tests | Playwright | Real-browser interaction and later permitted assistance |
| Worker runtime | Separate Node process using the same application services | Durable tasks without a separate queue service |

Dependency versions must be selected and locked during project bootstrap. Do not assume a package version from this specification. Use maintained stable releases and verify their Node 26 compatibility before installation.

### 9.2 Application structure

Start as one SvelteKit application with clear internal modules, not microservices:

- SvelteKit pages and server endpoints for the UI/API.
- Domain modules for profiles, preferences, jobs, matching, applications, and notifications.
- Source adapters behind a small common interface.
- A persistence layer using Drizzle repositories.
- A separate worker entry point that imports shared search and notification services.
- A local data directory outside the public/static web root.

Suggested structure (adjust only when a concrete requirement justifies it):

```text
maxer/
├── AGENTS.md
├── README.md
├── SECURITY.md
├── spec.md
├── src/
│   ├── app.html
│   ├── routes/
│   └── lib/
│       ├── components/
│       ├── domain/
│       ├── server/
│       │   ├── auth/
│       │   ├── db/
│       │   ├── jobs/
│       │   ├── applications/
│       │   ├── sources/
│       │   └── worker/
│       └── shared/
├── drizzle/
├── tests/
├── static/
├── scripts/
├── package.json
├── package-lock.json
└── svelte.config.js
```

### 9.3 Background processing

The worker must be a separate process from the web server. Durable work state is stored in SQLite, not only in memory.

- Scheduled searches and one-off search runs are persisted.
- Worker claims use transactional state changes and time-limited leases.
- Jobs have idempotency keys where practical.
- A crashed worker's lease expires and work becomes eligible for retry.
- Retry count, next attempt, last error category, and timestamps are stored.
- Use bounded retries with exponential backoff and source-specific limits.
- The initial deployment runs one worker process against one SQLite database.
- Do not add Redis or a general-purpose queue unless actual throughput or concurrency requires it.

SQLite must use WAL mode, a busy timeout, foreign keys, and explicit transaction boundaries. Keep write transactions short. The worker must not hold a database transaction open while waiting for a network request.

### 9.4 Runtime and deployment

- Bind to loopback (`127.0.0.1`) by default.
- Store the database and uploaded documents in a private user-data directory, not in the repository or web root.
- Provide separate commands for the web server and worker.
- Support running both in development and as user-level systemd services on Linux after the base application is working.
- Remote hosting is out of MVP scope. If added later, it requires a separate threat-model and deployment review.

## 10. Core data model

All records use stable internal IDs. Store timestamps in UTC and render in the user's local timezone. Avoid storing exact home coordinates when an approximate search location is sufficient.

### 10.1 Main entities

**Profile**
- `id`, `display_name`, `email`, `phone` (optional)
- `search_location_label`, `search_postal_code` (optional)
- `created_at`, `updated_at`

**JobPreferences**
- `id`, `profile_id`
- `employment_types`, `employment_relationships`, `work_arrangements`
- `experience_level`, `education_maximum`
- `minimum_pay`, `pay_period`, `currency`
- `schedule_preferences`, `include_keywords`, `exclude_keywords`
- `excluded_industries`, exclusion booleans
- `notification_threshold`, `refresh_interval`, `quiet_hours`

**SourceConfiguration**
- `id`, `source_type`, `display_name`, `enabled`
- `public_board_identifier` or provider credential reference
- `configuration_json` with validated, non-secret fields only
- `last_success_at`, `last_error_at`, `last_error_code`

**JobPosting**
- `id`, `canonical_key`, `title`, `employer_name`
- `location_text`, optional coarse coordinates
- `employment_type`, `employment_relationship`, `work_arrangement`
- `pay_min`, `pay_max`, `pay_period`, `currency`
- `experience_requirements`, `education_requirements`, `schedule_text`
- `description_text`, `posted_at`, `updated_at_source`
- `first_seen_at`, `last_seen_at`, `last_verified_at`
- `status` (`active`, `stale`, `closed`, `unknown`)

**JobSourceRecord**
- `id`, `job_posting_id`, `source_configuration_id`
- `source_job_id`, `source_url`, `apply_url`
- `retrieved_at`, source-provided dates/status
- minimized `raw_metadata_json`

**JobMatch**
- `id`, `profile_id`, `job_posting_id`
- `score`, `score_breakdown_json`, `match_reasons_json`, `concerns_json`
- `scoring_version`, `evaluated_at`

**JobDisposition**
- `id`, `profile_id`, `job_posting_id`
- `state` (`saved`, `hidden`, `seen`, `applied`)
- `updated_at`

**Application**
- `id`, `profile_id`, `job_posting_id`
- `status`, `applied_at`, `follow_up_at`
- optional contact details, notes, submission confirmation
- `created_at`, `updated_at`

**ApplicationStatusEvent**
- `id`, `application_id`, `from_status`, `to_status`, `occurred_at`, optional note

**ApplicationDocument** (Phase 2)
- `id`, `application_id`, `document_type`, `file_path`, `version`
- `generated_at`, `user_approved_at`, `content_hash`

**ScheduledTask / SearchRun**
- persisted search schedule, due time, lease, retry count, state, and run history

**AuditEvent**
- `id`, `event_type`, `entity_type`, `entity_id`, minimized details, `created_at`

## 11. Initial API surface

Routes may change during implementation, but equivalent capabilities must exist.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/profile` | Read local profile |
| PUT | `/api/profile` | Update local profile |
| GET | `/api/preferences` | Read preferences |
| PUT | `/api/preferences` | Update preferences |
| GET | `/api/sources` | List configured source boards and current health summary |
| GET | `/api/sources/:id/history` | Read paginated source-health history |
| POST | `/api/sources` | Add a source configuration |
| PATCH | `/api/sources/:id` | Edit/enable/disable a source |
| POST | `/api/searches` | Start an on-demand search |
| GET | `/api/searches/:id` | Read search progress/results |
| GET | `/api/jobs` | List, filter, sort jobs |
| POST | `/api/jobs` | Add a manually captured job |
| GET | `/api/jobs/:id` | Read details and match reasons |
| PATCH | `/api/jobs/:id/disposition` | Save, hide, reopen, or mark seen |
| POST | `/api/jobs/:id/recheck` | Revalidate with a supported source |
| GET | `/api/applications` | List/filter applications |
| POST | `/api/applications` | Create application record |
| PATCH | `/api/applications/:id` | Update status, notes, and follow-up |
| GET | `/api/system/health` | Check app, DB, and worker status |

All private endpoints require an authenticated local owner session and server-side authorization.

## 12. User interface

### 12.1 Primary navigation

- Dashboard
- Find jobs
- Saved jobs
- Applications
- Profile
- Search preferences
- Sources and system status

Resume/document tools may appear when Phase 2 is implemented.

### 12.2 Job result card

Each card should show:

- Job title and employer.
- Location and work arrangement.
- Pay when available, otherwise “Pay not disclosed”.
- Employment type and direct-hire confidence/unknown status.
- Match score and a short, concrete match explanation.
- Posting date if supplied and last-checked time.
- Visible warnings for missing information, unverified/stale listings, and potential staffing-agency roles.
- Actions: View, Save, Dismiss, Track application.

Keep scanning efficient. Avoid decorative metrics, oversized cards, and redundant labels.

### 12.3 Dashboard

Show new high-match jobs, saved jobs, active applications, upcoming follow-ups, recent changes, and source health. Source details must expose the full paginated history of fetch attempts. Empty states must explain how to add sources or start a search.

### 12.4 Application tracker

Provide a searchable list and compact status grouping. Make follow-up dates and next actions easy to find. Avoid requiring kanban as the only way to use the tracker.

## 13. Reliability and performance

- A failed connector must not fail an entire search.
- Every source request uses bounded timeouts and provider-specific limits.
- Scheduled work survives web server and worker restarts.
- Repeated search runs do not create duplicate jobs or applications.
- UI states distinguish loading, empty, partial results, stale results, and errors.
- Timestamps are stored in UTC and displayed in local time.
- The MVP should remain responsive with thousands of listings and hundreds of applications.
- Health status exposes database connectivity, worker heartbeat, queued work, and source health.
- No background process may silently consume unbounded CPU, memory, disk, or network resources.

## 14. Testing and quality requirements

### Unit tests

- Source payload parsing and validation.
- Normalization and canonical keys.
- Duplicate detection and ambiguous-match behavior.
- Hard filters and ranking breakdowns.
- Unknown/missing field handling.
- Application status transitions and duplicate prevention.
- Task leasing, retries, idempotency, and recovery after lease expiry.

### API and integration tests

- Call SvelteKit route handlers with authenticated and unauthenticated request contexts.
- Verify request parsing, schema validation, status codes, and not-found behavior.
- Exercise owner setup/login/logout, source create/update/history, manual jobs and dispositions, application create/update, preferences, scheduling, on-demand searches, export, and deletion.
- Use temporary SQLite data directories and real migrations; verify API writes persist in repository reads and exports.
- Test source adapters with sanitized fixtures and mocked HTTP responses, including partial-source failures, retry behavior, and search-run history.
- Verify account deletion clears owner data and permits first-run setup again.

### End-to-end tests

- Run the production server against a separate temporary data directory.
- Complete first-run owner setup in a real browser.
- Capture a job, create an application, update notes/follow-up/status, and verify persisted UI state.
- Download and inspect the JSON export.
- Permanently delete the workspace and verify first-run setup is available again.
- Add source-search, source-health pagination, lock/re-authentication, and worker-restart scenarios as those workflows are expanded.

### Quality gates

CI must run strict type checking (including E2E TypeScript), the complete Vitest suite twice, a production build, and the Playwright Chromium suite against the production server with an isolated data directory. Keep the lockfile committed and avoid unreviewed dependency additions.

## 15. Implementation phases

### Phase 0 — Foundation (current)

- Establish project specification, README, agent instructions, and security policy.
- Confirm stack and source strategy.
- No application code until this documentation foundation exists.

**Exit criteria:** Four project documents are present, consistent, and reviewed.

### Phase 1 — Functional core

- Scaffold SvelteKit + Svelte 5 + TypeScript + Tailwind CSS.
- Set up SQLite, Drizzle schema, migrations, and private data directory.
- Implement local owner setup/authentication.
- Implement profile and preference storage.
- Implement source registry and Greenhouse/Lever employer-board adapters.
- Implement manual job capture.
- Implement normalization, deduplication, hard filters, and explainable scoring.
- Implement persisted worker and on-demand search.
- Implement job dashboard, dispositions, and application tracker.

**Exit criteria:** A user can configure employer boards, run a search, review traceable results, save/dismiss jobs, and track applications across restarts. A failed source does not destroy successful results.

### Phase 2 — Documents and application preparation

- Local PDF/DOCX resume parsing and validation.
- Confirmed profile extraction and correction.
- Truthful, job-specific resume suggestions and cover letters.
- Optional AI provider adapter with explicit external-data consent.
- Versioned document storage and PDF/DOCX export.
- Application checklist and final review.

**Exit criteria:** User can prepare and export accurate documents, with generated claims traceable to confirmed profile data.

### Phase 3 — Permitted browser assistance

- [x] User-triggered, visible Playwright browser sessions for supported Greenhouse and Lever application pages, opened in a temporary isolated context with restricted request destinations.
- [x] Autofill only blank standard name, email, phone, and location fields using the confirmed profile on a user-triggered action; never overwrite existing values or fill screening, legal, eligibility, demographic, compensation, or attachment fields.
- [x] User-controlled screening, eligibility, and legal-question review: inspect visible prompts and choices only, draft answers in tab memory, require explicit user review before copying, and leave manual entry on the employer page to the user.
- [x] Explicit read-only final review with employer, role, visible field population status, selected attachment filenames and sizes; sensitive/custom answers remain uninspected and final submission remains manual.
- [x] Final submission is performed only by the user through direct interaction with the employer's visible final submission control; Maxer exposes no application submission endpoint or UI action.\n- [ ] Run headed Chromium smoke check on the target graphical desktop.\n- [ ] Review the applicable terms for each intended employer site; public job API access is not blanket permission for candidate-form automation.\n- [ ] Complete and record a permitted Greenhouse application smoke test.\n- [ ] Complete and record a permitted Lever application smoke test.

Browser assistance opens the supported employer page in an ephemeral isolated context and can autofill blank standard contact/location fields from the latest confirmed profile after a separate user action. A separate question-review action reads visible prompt labels and available choices only; it never reads existing answers or selections. A read-only final review shows the employer, role, visible field labels, population status for standard contact fields, selected attachment filenames and sizes; screening/legal/custom answer contents remain uninspected. User answer drafts remain in tab memory, require an explicit reviewed confirmation before copying, and must be pasted into the employer form by the user. Maxer does not fill, infer, persist, or submit screening, eligibility, or legal answers. Maxer also never activates employer controls programmatically or submits the application; the user directly operates the employer's visible final submission control.

**Implementation exit criteria:** Met in code and verified by CI. Browser assistance never bypasses site controls or submits an application; the user directly performs the final action.

**Local acceptance gate:** Pending. Run the headed Chromium check and employer-specific Greenhouse/Lever permission and form smoke tests in [docs/phase-3-acceptance.md](docs/phase-3-acceptance.md). Do not treat public job-posting API access as permission to automate candidate forms. Mark only providers with confirmed permission and a successful local test as accepted.

### Phase 4 — Expanded sources and operational polish

- Add approved aggregator connectors when access and licensing are verified.
- Improve source discovery, ranking feedback, backup/restore, notifications, and commute estimates.
- Add optional multi-profile or hosted operation only if justified by a concrete need and a revised security review.

## 16. Definition of done for Phase 1

- [ ] App runs locally using documented commands.
- [ ] Loopback binding and local owner authentication are enabled by default.
- [ ] User can configure profile and search preferences.
- [ ] User can configure Greenhouse/Lever employer-board identifiers.
- [ ] User can manually capture a job.
- [ ] Search runs through a persistent worker and survives restarts.
- [ ] Results are normalized and deduplicated without unsafe merging.
- [ ] Hard filters run before scoring.
- [ ] Scores have a reproducible explanation and scoring version.
- [ ] Source, retrieval time, and verification state are visible.
- [ ] Failed sources produce partial results and a visible error.
- [ ] User can save, hide, reopen, and revisit jobs.
- [ ] User can create and update application records and reminders.
- [ ] Duplicate applications are prevented by default.
- [ ] Sensitive data is outside the web root and absent from logs.
- [ ] User can export and permanently delete local data.
- [ ] Unit, integration, and critical E2E tests pass.

## 17. Open decisions (must be resolved during onboarding or when needed)

1. Exact preferred search ZIP/location and commute radius.
2. Minimum acceptable pay and pay period.
3. Acceptable shifts, weekends, evenings, and overnight schedules.
4. Whether remote roles should be included.
5. Employer career boards to configure initially.
6. Whether any licensed aggregator API is available and permitted.
7. Whether the user wants optional AI document assistance and which provider they authorize.
8. Whether notifications should remain in-app or include an external channel.

Do not block the first implementation on optional Phase 2–4 decisions. Ask only for preferences needed by the feature being implemented.

## 18. Reference documentation

- [SvelteKit adapters](https://svelte.dev/docs/kit/adapters)
- [Drizzle ORM — SQLite](https://orm.drizzle.team/docs/get-started/sqlite-new)
- [Node.js release schedule](https://nodejs.org/en/about/previous-releases)
- [Greenhouse Job Board API](https://docs.greenhouse.io/job-board)
- [Lever Postings API](https://github.com/lever/postings-api)


### 6.8 Application preparation and final review

Every tracked application has a private, persistent preparation checklist covering job/employer details, the application destination, contact information, resume accuracy, qualifications, tailored document review, required attachments, screening answers, and employer instructions. A user must complete every item and explicitly confirm the final review before an application can be marked **Ready to apply**. Changing any checklist item clears the prior final-review timestamp and returns a ready application to **Preparing**. This review records user confirmation only; it does not submit an application, answer legal declarations, or contact an employer. The user performs the final submission on the employer's site.
