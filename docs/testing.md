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
| ATS browser fixtures | Employer-form controls, accessible labels, dynamic fields, uploads, and intercepted submissions | `npm run test:ats-hermetic` |
| Desktop tests | Electron URL policy, queue state, and platform keyring behavior | `desktop/*.test.mjs`; `npm run test:desktop` |
| Browser-worker tests | Python worker protocol, process lifecycle, and IPC behavior | `python/tests/`; `npm run test:browser-worker` |
| Operational rehearsals | Backup/restore, worker restart, active-crawl recovery, and cross-process verification | Rehearsal scripts |
| Document interoperability | Generated PDF/DOCX opening and rendering through external tools | `npm run test:document-exports` |
| Mutation testing | Whether focused tests detect deliberate changes in application-adapter logic | `npm run test:mutation` |

## Local commands

Install locked dependencies first:

```bash
npm ci
npm run check
npm run lint
npm run docs:check
```

Run the complete Vitest suite:

```bash
npm test
npm run test:twice
```

Run focused suites while iterating:

```bash
npm run test:api
npm run test:api-security
npm run test:security
npm run test:application
npm run test:ats-hermetic
npm run test:desktop
npm run test:browser-worker
```

Run browser and operational checks:

```bash
npx playwright install chromium
npm run test:e2e
npm run test:backup-restore
npm run test:worker-restart
npm run test:worker-active-crawl
npm run test:employer-refresh-workers
npm run test:document-exports
```

Run broad verification:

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

## Coverage gaps and expansion policy

The current suite is broad but does not prove that every statement, branch, or UI interaction is tested. Test-file count is not a coverage metric.

1. **API route completeness:** there are substantially more handlers than route-specific tests. The unauthenticated API matrix and vault/auth route tests are a security baseline, not a substitute for valid-input, invalid-input, ownership, and state-transition tests for every route family.
2. **Svelte component behavior:** most components are exercised through Playwright or typechecking rather than isolated component tests. Add a component test harness before claiming component-level coverage.
3. **Coverage measurement:** the current Vitest configuration has a partial server-source include list and no enforced repository-wide line, function, branch, or statement thresholds. Do not treat a green test run as a coverage percentage.
4. **Mutation scope:** Stryker currently focuses on application-adapter modules. Expand mutation targets only when runs remain deterministic and practical.
5. **Platform packaging:** desktop unit tests do not replace installing and launching packages on each supported operating system.

Raise coverage gradually. Establish a trustworthy measured baseline, then ratchet thresholds for critical modules. Do not lower thresholds or add broad exclusions just to make CI green. New features should include tests in the same pull request, and bug fixes should add a regression test that fails before the fix.
