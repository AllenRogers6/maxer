# Testing and verification

Maxer uses a layered test strategy. A passing unit suite is necessary but does not prove that the full user journeys, HTTP boundaries, browser integrations, desktop runtime, database recovery, and generated documents work together.

## Test layers

| Layer | What it verifies | Main location or command |
| --- | --- | --- |
| Pure unit tests | Parsing, normalization, ranking, validation, state transitions, and deterministic business rules | `src/lib/**/*.test.ts`; `npm test` |
| API route tests | Request validation, status codes, ownership boundaries, and safe error handling | `src/routes/api/**/*.test.ts`; `npm run test:api` |
| Security regression tests | Session lifecycle, login throttling, origin checks, vault authorization, encryption, and safe public fetching | `npm run test:security` |
| SQLite integration tests | Migrations, foreign keys, query plans, transactions, encryption, backups, and process coordination | `src/lib/server/**/*.test.ts`; rehearsal scripts |
| Browser end-to-end tests | Navigation, forms, uploads, approvals, persistence, downloads, route rendering, and responsive layout | `e2e/`; `npm run test:e2e` |
| Isolated DOM components | Svelte disclosure persistence, toast queue bounds, dismissal, and async action failures in a browser-like DOM | `*.dom.test.ts`; `npm run test:component-dom` |
| Cross-feature/UI journeys | Source and plugin permission changes, recommendation feedback, notifications, progress goals, toast actions, and disclosure persistence | `npm run test:feature-journeys` |
| ATS browser fixtures | Employer-form controls, accessible labels, dynamic fields, uploads, and intercepted submissions | `npm run test:ats-hermetic` |
| Desktop tests | Electron URL policy, queue state, platform keyring behavior, and child-process shutdown faults | `desktop/*.test.mjs`; `npm run test:desktop` |
| Browser-worker tests | Python worker protocol, process lifecycle, and IPC behavior | `python/tests/`; `npm run test:browser-worker` |
| Application session recovery | Fresh-process recovery of interrupted submissions, uncertain-outcome quarantine, and lost-browser checkpoint preservation | `scripts/rehearse-application-session-recovery.ts`; `npm run test:application-recovery` |
| Managed browser crash recovery | Kills the Maxer browser-session worker and its actual headless Chromium process, then recovers the expired browser lease and pauses its application queue in a fresh process | `npm run test:managed-browser-recovery` |
| Operational rehearsals | Backup/restore, worker restart, active-crawl recovery, and cross-process verification | Rehearsal scripts |
| Document interoperability | Generated resume/CV PDF and DOCX opening and rendering through external tools; renderer unit coverage exercises all academic CV templates and the A4 preset | `npm run test:document-exports`; `src/lib/server/document-rendering.test.ts` |
| Mutation testing | Whether focused tests detect deliberate changes in application-adapter logic; run manually when ready | `npm run test:mutation` or the manual Mutation tests workflow |
| Live recommendation embedding smoke | Real llama.cpp startup, Nomic GGUF embeddings, and temporary-database persistence; requires already-installed local assets | `npm run test:recommendation-embeddings-live` |

## Pre-release quality and accessibility boundaries

`npm run test:pre-release-quality` combines the deterministic resume-quality suite, UI-system contracts, and the cross-feature browser journeys. The browser journey checks accessible names, duplicate IDs, image alternatives, form-label references, main landmarks, visible keyboard focus, and horizontal overflow across authenticated routes. Its responsive matrix includes 640 CSS pixels (the reflow width equivalent to a 1280 CSS-pixel desktop at 200% zoom) and 320 CSS pixels.

These automated checks do not replace manual accessibility acceptance. A release reviewer must still exercise complete workflows using keyboard alone, inspect focus order/restoration and dialog behavior, test actual browser zoom, and review spoken output and announcements with screen-reader software on target operating systems. Record the screen reader, browser, OS, routes, date, and findings in [the release readiness review](release-readiness-review.md).

The same release review also records which quality claims require human tailoring evaluation, real-device performance baselines, an independent security assessor, or signed native packages. Test results and source-level checks must not be used to imply those external gates are complete.

## Repository-wide static audits

The **Repository static audit** workflow runs two complementary inventories and uploads the reports:

- `npm run audit:unused` runs Knip 6.49 with the SvelteKit and Svelte plugins auto-detected from the project dependencies. `.knip.json` enables entry-file export analysis because Maxer is a private application, not a published library. The report includes unused exports, files, and dependencies.
- `npm run audit:duplicates` runs jscpd 5.4 over the application, server, routes, scripts, desktop shell, browser extension, Python worker, and E2E source. It ignores tests/specs and fixture/generated trees so repeated test data does not dominate the implementation report.

Knip is a failing gate: new unused files, exports, dependencies, and unresolved entry points fail the audit. The jscpd gate allows at most 1.3% duplicated lines. A local run on 2026-12-01 at commit `05abb1eda049a1dca7b404c7a5829cee74981a79` measured 56 clone groups and 665 duplicated lines (0.86% overall; 0.93% within TypeScript) across 414 files. This is below the 1.3% gate and improves on the previously recorded 71 groups / 865 lines (1.11%). Re-run `npm run audit:duplicates` after further changes to measure the current tree. Review every clone before consolidating it; do not delete or merge code solely because it looks similar. Check dynamic imports, route discovery, plugin entry points, serialized browser callbacks, worker launch paths, and compatibility reads before changing implementation.

The worker tracks active crawls, scheduled refreshes, and distributed-lease heartbeats and drains them after graceful SIGINT/SIGTERM shutdown. `worker-task-drain.test.ts` verifies that draining waits for in-flight tasks registered during shutdown and safely settles rejected work.

The API route inventory logs its current module/method counts and the exact exported methods lacking direct invocation coverage. A direct invocation is only a lower-level guard: high-risk endpoints still need valid request payloads, response assertions, and persisted-state checks.

The packaged desktop smoke suite checks the authenticated route pages, PDF.js preview/edit interaction, renderer exceptions, and horizontal overflow at 768px, 390px, and 320px. It also verifies keyboard activation of the mobile navigation, Escape-to-close focus restoration, and the navigation's accessible name/expanded state. These automated checks do not replace manual screen-reader testing, platform-specific focus review, visual hierarchy, and content-quality acceptance.

## Local commands

Install locked dependencies first:

```bash
npm ci
npm run check
npm run lint
npm run docs:check
```

The documentation-link checker ignores generated output, dependencies, build artifacts, and both `stryker-tmp/` and `.stryker-tmp/` mutation-test workspaces. Only maintained project documentation is included in link validation.

Run the complete Vitest suite:

```bash
npm test
npm run test:twice
```

Run focused suites while iterating:

```bash
npm run test:api
npm run test:api-security
npm run test:application-recovery
npx playwright install chromium
npm run test:managed-browser-recovery
npm run test:security
npm run test:application
npm run test:ats-hermetic
npm run test:desktop
npm run test:browser-worker
npm run test:feature-journeys
npm run test:component-dom
npm run test:coverage
npm run test:mutation
# Uses the runtime and Nomic model configured in Maxer; path overrides are optional
npm run test:recommendation-embeddings-live
```

Run browser and operational checks:

```bash
npx playwright install chromium
npm run test:managed-browser-recovery
npm run test:e2e
npm run test:backup-restore
npm run test:worker-restart
npm run test:worker-active-crawl
npm run test:employer-refresh-workers
npm run test:document-exports
```

The normal `verify` and `check:all` commands also run the isolated DOM component suite.

Run broad verification (including the isolated DOM suite, API authorization matrix, durable application recovery, and full Playwright E2E suite):

```bash
npm run verify
```

Some operational and document checks require native tools documented in the development guide.

## Test design requirements

### Isolation and repeatability

- Use a unique temporary `MAXER_DATA_DIR` for tests that exercise SQLite, credentials, documents, or worker state.
- Close database handles, stop child processes, restore environment variables, and remove temporary data in cleanup blocks.
- Tests must be safe to run twice and must not depend on data or state left by another test.
- Use fixed clocks, deterministic fixtures, and seeded data for business-rule tests. Avoid timing assertions except when testing timeouts directly.
- Restore process globals, environment variables, fake timers, and module state even when assertions fail.

### Mocking boundaries

- Prefer real SQLite and real route handlers for authentication, persistence, permissions, encryption, and transaction behavior.
- Stub outbound network traffic at the transport boundary. Unit tests must not depend on live job boards, mail providers, model servers, or public websites.
- Keep ATS fixtures local and deterministic.
- Do not mock the function being tested. Mock only external systems or nondeterministic boundaries.
- Use synthetic data. Never commit a real resume, credential, mailbox message, browser profile, or personal database.

### Security expectations

Sensitive APIs should be tested for unauthenticated access, malformed input, invalid identifiers, cross-owner access where applicable, and safe failures. Secret-reveal endpoints also need tests proving that secrets are not returned by list/status endpoints and that revealing them requires owner authentication plus an unlocked and recently authenticated vault.

Authentication tests should cover first-run setup, duplicate setup, password verification, session creation and rotation, expiry, revocation, cookie attributes, logout, and rate limiting. Browser-extension tests should verify each permission independently, including denied cross-scope operations and revoked tokens. External import authorization should cover bearer-token configuration, exact header matching, and streaming body limits.

File and network boundaries should include oversized inputs, malformed containers, misleading MIME types, traversal attempts, redirects, DNS/IP policy changes, timeouts, and partial failures.

### User-workflow expectations

Critical journeys should be exercised through the running application, not only by helper tests. Maintain browser coverage for setup, onboarding, authenticated page navigation, connected-account creation, vault initialization and lock/recovery workflows, resume content editing and custom-design persistence, PDF/DOCX exports, job capture, application tracking, profile extraction and confirmation, job-specific resume tailoring, cover-letter creation, data export, and permanent deletion.

UI checks should use accessible labels and roles. Include narrow viewport checks for primary screens and assert that route loads do not produce server errors or uncaught browser exceptions.

## High-risk API and workflow regression coverage

The expanded branch includes focused regression suites for these stateful boundaries:

| Area | Regression coverage |
| --- | --- |
| Source access policies | Default-deny initialization, authentication, policy persistence, approved/restricted/revoked states, HTTPS evidence, permission-basis requirements, capability allowlists, malformed policy input, and rate-limit bounds |
| Saved resume and CV documents | Strict section validation, CV academic-section persistence with a first-class academic template, custom-section persistence, optimistic revision conflicts, PDF preview headers/content, and safe handling of corrupted stored JSON |
| Confirmed profile persistence | Manual edits require explicit review, the PUT response reads the profile back after commit, the GET endpoint returns saved profile state, and unauthenticated reads are rejected |
| Resume and CV Studio saved designs | Separate authenticated create/list/update/delete libraries, first-class academic template IDs, schema validation, optimistic version conflicts, stale-write rejection, and cross-studio isolation |
| Local AI settings | Authentication, strict input validation, numeric/path/hash bounds, partial-update behavior, and preservation of settings omitted from a patch |
| Plugin packages | ZIP corruption, traversal and size limits, malformed archives, inspection-token owner/digest binding, one-time token use, over-grant prevention, and inspection without installation side effects |
| Browser assistance | Authentication, malformed startup and pause/resume requests, typed manual-handoff errors, absent-session inspection, and idempotent stop behavior |
| Browser attachment planning | Role-specific document-to-field mapping, accepted formats, multiple-file handling, preservation of employer-owned selections, pending-selection identity, stale pending cleanup, and already-verified field exclusion |
| Browser attachment and Auto Apply in managed Chromium | Production `PlaywrightBrowserDriver`, real Chromium file input, production attachment service, upload diagnostics and evidence, Auto Apply preparation, a prefilled employer question requiring manual review, review-bound one-time approval, real submit-control click, exact payload gate, and synthetic multipart confirmation fulfilled inside the test route. The adapter is not marked live-verified, so the attempt is quarantined as uncertain and replay is rejected. No request reaches an ATS. | `e2e/application-lifecycle.spec.ts` |
| Autofill safety | Required-field blockers, invalid-field preservation, duplicate/ambiguous identity rejection, and exact employer-configured mappings | `src/lib/server/application-form-model.test.ts`; `npm run test:ats-hermetic` |
| Recommendation embeddings | Fake-runtime integration coverage for generation, normalized persistence, idempotent hashing, failed/incomplete responses, semantic opt-out, and cosine ranking; an additional live smoke test starts the configured llama.cpp runtime with the configured Nomic Embed Text v1.5 GGUF model and checks real job/profile vectors, persistence, idempotency, and relevant-vs-unrelated ranking | `src/lib/server/recommendation-embeddings.integration.test.ts`; `npm run test:recommendation-embeddings-live` |
| Submission recovery and retry | Interrupted `submitting` records become `uncertain`, manual non-submission requires an explicit confirmation, retry requires a fresh final review, and manual submission evidence is persisted | `src/routes/api/application-sessions/application-sessions-api.test.ts`; `npm run test:application-recovery` |
| Browser upload confirmation | Greenhouse storage-response evidence combined with visible filename/no-pending/no-error signals, adapter-specific confirmation modes, and conservative cleanup after explicit upload failure |
| Browser upload network diagnostics | Actual Chromium multipart upload request/response/failure capture, per-attempt reset, bounded event retention, and URL-path/query redaction |
| Application sessions | API-level queue creation, duplicate-application rejection, pause/resume, concurrency enforcement, preparation failure/retry, stopped-session behavior, uncertain-outcome recovery, fresh-review gates, and manual submission evidence |
| API route inventory and positive contracts | Direct test imports for every discovered API handler module; the route guard logs the live counts for exported methods, directly invoked methods, and uncovered methods, with the historical 135-method uncovered-inventory ceiling retained as a temporary ratchet; positive valid-request and persisted-state contracts cover job/app lifecycle, career assessments/workspaces, source policies and bulk toggles, cluster heartbeat/leases, browser-extension bulk import, guest auth, Local AI, recommendations, custom feeds, search, notifications, exchange rates, diagnostics, privacy, debug, and generated documents. Provider transports are deterministic fixtures. | `src/routes/api/api-route-coverage.test.ts`; `src/routes/api/api-positive-contracts.test.ts`; `src/routes/api/api-specialized-positive-contracts.test.ts` |
| Resume and generated-document APIs | Multipart PDF upload/list/download/preview, actual local PDF text extraction, reviewed profile confirmation and delete; confirmed cover-letter creation/edit/export/revision restore; tailored-resume creation, page planning, preview, ATS lint, evidence graph, export, and revision restore | `src/routes/api/document-lifecycle-contracts.test.ts` |
| Employer application adapters | Exact-host creation/update, capability defaults, persistence, invalid platforms/hosts, and owner authentication |
| Application workflow | Partial preference updates, bounded defaults, reply-proposal acceptance/dismissal, and the resulting application-state transitions |
| Job disposition | Saved/hidden/seen/applied state persistence, authentication, malformed requests, and missing-job behavior |
| Provider and runtime failures | HTTP 429/503 cooldown persistence, connection resets, invalid provider payloads, discovery timeouts/lease release/retry, server readiness timeouts, child exits, spawn errors, and forced shutdown |
| Toast UI | Duplicate suppression, four-message queue bound, dismissal, assertive error announcements, and action success/failure handling; isolated DOM tests cover queue overflow and rejected actions |
| Disclosure UI | Keyboard operation, ARIA state, persisted expansion state, advanced-mode defaults, and explicit user-choice precedence in a guarded component-only Playwright harness |
| Cross-feature workflow | Job capture, recommendation impression/click/feedback, progress goal completion, achievement notifications, source restriction, plugin storage permission grant/revocation, and authenticated page rendering |

Focused browser journeys can be run independently:

```bash
npx playwright test \
  e2e/cross-feature-journey.spec.ts \
  e2e/toast-host.spec.ts \
  e2e/z-ui-components.spec.ts
```

The browser attachment-assignment planner can be checked independently with:
```bash
npx vitest run src/lib/server/browser-assistance-attachment-plan.test.ts
```

The plugin package, source-policy, local-AI, application-session, browser-assistance, positive route-contract, and generated-document lifecycle regressions run through `npm run test:api`. `npm run test:api-security` verifies the unauthenticated access matrix for every discovered API handler. Positive route tests use real handlers and isolated SQLite state; only external provider boundaries (job search, inbound page retrieval, exchange-rate HTTP, custom-feed preview, and credential-manager CLI) are replaced with deterministic fixtures.

These additions are complementary to the existing SQLite transaction-failure tests, corrupted-plugin-archive parser tests, backup/restore rehearsal, worker restart and SIGKILL recovery rehearsals, desktop tests, and PDF/DOCX interoperability checks. The desktop child-process lifecycle tests deterministically simulate graceful exit, ignored SIGTERM, forced SIGKILL, already-exited children, and signal-delivery errors. Employer-board refresh tests now also exercise a discovery-provider timeout, lease release, and a successful retry. They do not claim to simulate every operating-system process failure or provider outage.

## Coverage measurement and expansion policy

The matching Vitest 5.1.0 V8 provider is pinned in the lockfile. Run `npm run test:coverage` to produce text, LCOV, and HTML reports over server modules and API route modules. The first clean-install baseline measured 56.73% statements, 49.39% branches, 60.18% functions, and 59.94% lines. Global regression floors are set conservatively below that baseline at 55% statements, 47% branches, 58% functions, and 58% lines. Raise these floors as coverage improves; do not lower them or exclude difficult modules to make CI pass. The current suite is broad but does not prove that every statement, branch, or UI interaction is tested. Test-file count is not a coverage metric.

1. **API route completeness:** the route inventory guard discovers every `+server.ts` module under `src/routes/api` and requires a direct import from at least one route-level test. This prevents a new handler module from appearing without any test coverage. The positive-contract suites invoke valid requests and verify persisted state for the route families listed above; focused suites cover the stateful application, browser, plugin, source, vault, Local AI, recommendation, and Resume Studio paths. The route-inventory test prints the live exported-method and direct-invocation counts on each run. A direct invocation is call-site evidence, not proof of a valid request or persisted-state contract. The inventory guard requires every handler module to be imported, every imported method to be called, and the remaining uncovered-method inventory to stay at zero. This is a coverage ratchet, not a claim that every API method has a positive valid-input contract: the positive-contract suites and focused route tests provide successful request and persisted-state assertions for their declared paths. Add a focused valid-request and state assertion when expanding coverage; do not treat a non-5xx response to an empty payload as a successful contract. Maxer currently uses a single local owner rather than multi-tenant resource ownership, so cross-owner isolation is not a meaningful invariant unless multi-user support is added.
2. **Svelte component behavior:** the guarded `/test-harness/components` route mounts the disclosure component without relying on account setup or onboarding. It is enabled only by the Playwright web-server environment and returns 404 otherwise. The global toast host also exposes a hydration-ready marker so browser tests dispatch events only after its listener is attached. Isolated component tests use the `happy-dom` Vitest environment and Svelte's `mount`/`unmount` APIs to exercise actual DOM events and state updates without booting the full application. The `test:feature-journeys` lifecycle hook builds the production bundle before launching Playwright, preventing standalone runs from exercising stale build output.
3. **Browser and live-model boundaries:** the managed Auto Apply E2E now starts the production `PlaywrightBrowserDriver` and Chromium, performs the actual preparation/review/one-time-approval flow, clicks the employer submit control, and checks the exact payload through the production submission gate. Its only submission endpoint is a test-only intercepted synthetic Lever fixture; the fixture response is fulfilled only after the reviewed payload matches, the submission is recorded as uncertain because the adapter is not live-verified, and replay is rejected. It never submits to a real employer. The live recommendation smoke test uses the runtime/model selected in Maxer (or explicit path overrides), creates an isolated database, runs a real llama.cpp server with Nomic Embed Text v1.5, and verifies real embeddings and ranking. CI integration tests continue to use a fake local llama.cpp-compatible process so normal checks do not download or require a multi-gigabyte model.
4. **Mutation scope:** Stryker now includes the application submission-approval token, browser upload diagnostics, and local recommendation embedding modules in addition to adapter, form-model, field-evidence, fill-plan, and submission-payload code. Their focused regression suites run as part of the mutation command. `npm run test:mutation` runs in a separate CI workflow so it does not lengthen the normal developer verification loop. Expand targets as deterministic regression suites become available.
5. **Platform packaging:** a separate matrix workflow now builds, installs, launches, and exercises the packaged application on Linux, macOS, and Windows. The result is reported by that workflow; desktop unit tests alone still do not replace a successful native launch on each platform.

Raise coverage gradually. Establish a trustworthy measured baseline, then ratchet thresholds for critical modules. Do not lower thresholds or add broad exclusions just to make CI green. New features should include tests in the same pull request, and bug fixes should add a regression test that fails before the fix.
