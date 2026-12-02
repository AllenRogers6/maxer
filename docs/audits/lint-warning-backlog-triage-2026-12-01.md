# Lint warning backlog triage — 2026-12-01

## Status

**In progress; not release-verified.** This review is isolated on `chore/lint-warning-backlog`, based on `main` at `3dda4541debdb0b541226499aeaabeb8eae27ec0`. It is a targeted source cleanup, not evidence that the repository-wide warning backlog is closed.

The previous repository audit recorded 1,442 Oxlint warnings, including unused variables/imports, non-null assertions, explicit `any`, function-scope warnings, awaits in loops, mutating sorts, and map-spread performance warnings. Those totals came from an earlier commit; **no fresh warning count has been generated for this branch**.

## Reviewed and changed

The source pass covered application adapters and fill planning; browser assistance, form capture, attachments, credentials, review, and egress; application workflow/submission; career assessment/discovery; job availability, requirement extraction, matching, and mailbox parsing; Junkie question identity/answer resolution; local-AI and recommendation scoring; resume evidence/tailoring; date, geo, IP, and public-fetch parsing; source scheduling/discovery; and worker lease handling.

Changes replace unchecked array/regex/Map accesses with explicit guards, narrow optional values before use, and fail closed when identity or evidence is incomplete. A typed employer field-mapping contract removes dynamic record double-casts. Browser profile field resolution is now a module-level helper. Browser runtime adapters resolve the supplied session back to the active managed session and verify both application ID and page identity before operating on it.

Notable behavior protections:

- Auto Apply requires a nonempty approval token before entering the submission path.
- External AI requests validate and narrow the configured API key before using it.
- Autofill blocks fields that lack trusted structural or semantic identity.
- Missing job URLs produce an unknown availability result, not an asserted fetch.
- Invalid/incomplete occupational interest profiles cannot produce a correlation score.
- Resume evidence reloads and local-AI recommendation vectors are checked rather than assumed present.

A regression test was added for incomplete and non-finite career-interest profiles. Existing tests in the affected modules still need to be run against this branch.

## Fresh lint evidence supplied on December 1, 2026

The user supplied a local `npm run lint` output against the audit branch before the remediation edits recorded below. That run completed with **0 errors and 1,284 warnings across 715 files**, versus the previous audit baseline of 1,442 warnings. This is a pre-remediation snapshot, not a post-cleanup measurement.

| Warning category | Count in supplied run |
| --- | ---: |
| `eslint(no-await-in-loop)` | 329 |
| `typescript(no-non-null-assertion)` | 317 |
| `eslint(no-unused-vars)` | 171 |
| `unicorn(consistent-function-scoping)` | 96 |
| `unicorn(no-array-sort)` | 87 |
| `typescript(no-explicit-any)` | 78 |
| `oxc(no-map-spread)` | 65 |
| `eslint(no-shadow)` | 49 |
| Other warning rules combined | 21 |

### Remediation after receiving that output

- **Unused variables/imports (171):** Reviewed every diagnostic location from the supplied output. Removed the large set of stale imports/constants in `browser-assistance.ts` after the browser workflow modules had been extracted, plus the remaining reported unused declarations and test imports across career discovery, labor-market, local-AI, browser assistance, document rendering, resume preparation, jobs, plugins, notifications, and supporting tests. Four test files replaced broad explicit-\`any\` Vitest mock signatures with inferred `vi.fn()` mocks.
- **Non-null assertions:** Replaced the reported production-path assertions with guards or narrowed locals across PDF preview matrix access, text-diff matrix/token access, theme color parsing, browser-session ownership, form/question identity, application materials/review snapshots/checklist state, resume evidence, local-AI metadata/vectors, recommendation scoring, job/source parsing, API owner IDs, and submission metadata. A subsequent source scan of the production files identified by the supplied lint output found no remaining non-null assertion operators in those paths. Test-only assertions remain for later fixture-by-fixture review.
- **Shadowing and maintainability:** Renamed nested values and extracted/narrowed helpers in cover-letter requirement expansion, interview-answer parsing, browser question capture, browser autofill mapping, plugin rule parsing, PDF font encoding, analytics date windows, CLI path resolution, and desktop command handling. Browser callbacks were kept isolated where serialized DOM context makes broad refactoring unsafe.
- **Mutating sorts:** Converted non-mutating ranking/list transformations to `toSorted()` across labor-market projections, career discovery, analytics, recommendation ranking, resume preparation, application question identities, source discovery, local-AI results, UI lists, CLI generation, and tests. This is a targeted subset of the 87 diagnostics; no blanket rewrite was applied to callers that intentionally need in-place ordering.

### Remaining review and verification
- **External parser and adapter boundaries:** Remaining type assertions at third-party boundaries, including SQLite statement results and `parse5` document-node typing, still require explicit review. Retain narrow assertions only where necessary and validate runtime shapes.

- **Await inside loops (329):** Reviewed the report's location inventory and the highest-volume groups. The dominant sites are ordered browser inspect/fill/readback flows, serialized page-evaluation callbacks, bounded stream readers with byte caps/cancellation, PDF page extraction with per-page cleanup, sequential redirect traversal, mail request/response handling, polling and task-drain loops, and crawler pagination/rate-limited fetches. These are intentionally sequential: replacing them with unbounded `Promise.all()` could violate backpressure, byte limits, provider pacing, page state, or cleanup order. The job-availability checker already uses batches of three rather than an unbounded fan-out. This is a reasoned triage, not a claim that all 329 locations were individually eliminated; retain valid sequential awaits and use the next lint report to isolate any independent loop still worth parallelizing.
- **Function-scope warnings (96):** Hoisted pure helpers for normalization, salary/date parsing, recommendation score averaging/overlap, model lookup, GPU memory conversion, profile matching, application label normalization, and document text/bullet handling. Kept helpers local where they capture UI state, are test fixtures, or execute inside serialized browser/page callbacks. The rule is not a blanket mandate to hoist every closure.
- **Map/copy-spread warnings (65):** The rule flags object spreads such as `{ ...item, changedField }` inside `.map()` callbacks, as well as array spreads inside `flatMap`. These allocate a new object/array on each iteration. Many occurrences normalize database rows, derive response DTOs, or preserve immutable UI state. Replacing them with in-place mutation can change caller-visible data; replacing them with explicit object construction may improve rule compliance without reducing allocations. No blanket rewrite was applied. The remaining sites need data-flow review and measurement before changing object ownership or mutability.
- **Array sort warnings (87):** Replaced the inspected non-mutating sorts with `toSorted()` across recommendation, career, labor-market, analytics, resume, UI, source-discovery, and script paths. Kept intentional in-place sorts; the exact post-change residual must come from a fresh lint run.
- **Shadowing (49):** Renamed the reported nested names in cover-letter weighting, interview-answer parsing, browser question capture, autofill configuration/helpers, plugin rules, PDF CID encoding, analytics date ranges, path resolvers, and desktop CLI handling. Some names in separate serialized/browser/test scopes remain by design.
- **Verification is pending:** No post-remediation `npm run lint`, `npm run check`, focused Vitest, build, Knip, or jscpd result is claimed. The repository requires Node 26.13 or newer; this environment did not execute that toolchain.

## Lint rule dispositions added during the 1.1 follow-up

The repository lint configuration now records two narrow policy decisions from the warning review:

- `eslint/no-await-in-loop` is disabled only for known sequential workflow modules. These loops preserve browser form state and action order, stream backpressure and cancellation, PDF page cleanup/order, provider pagination and rate limits, AI retry/backoff, worker lifecycle, or child-process/resource sequencing. The test-only override also disables this rule because test scenarios deliberately await each interaction in order. Do not use this exception as permission to parallelize these operations; any genuinely independent work should use bounded concurrency with explicit limits.
- `oxc/no-map-spread` is disabled because the flagged `.map()` callbacks intentionally create immutable copies of database rows, API DTOs, and UI state. The suggested in-place mutation can change caller-visible values and is not a safe mechanical optimization. Revisit only with ownership analysis and before/after measurements.
- `unicorn/consistent-function-scoping` is disabled for tests and a small set of stateful runtime modules whose callbacks must capture live UI state, browser bridge objects, message ports, or Electron lifecycle objects. The rule remains active in other production modules.

The adapter registry no longer imports provider fetch implementations at module load. Provider fetchers are dynamically loaded only when an adapter is invoked; this keeps the synchronous metadata/permission registry separate from provider modules and breaks the source-adapter/public-page/source-access import cycle without changing request ordering or policy checks.

These are explicit lint-policy dispositions, not evidence of a zero-warning run. The local lint and full verification commands below remain required before closing the audit.

## Required local verification

Run from this branch with the repository's supported Node version:

```bash
npm run lint
npm run check
npx vitest run \
  src/lib/career-assessment.test.ts \
  src/lib/application-adapter-config.test.ts \
  src/lib/server/application-field-evidence.test.ts \
  src/lib/server/application-form-model.test.ts \
  src/lib/server/application-workflow.test.ts \
  src/lib/server/application-submission-approval.test.ts \
  src/lib/server/ai-document-assistance.test.ts \
  src/lib/server/browser-assistance.test.ts \
  src/lib/server/browser-assistance-attachments.integration.test.ts \
  src/lib/server/local-ai-intelligence.test.ts \
  src/lib/server/recommendation-platform.ranking.test.ts \
  src/lib/server/recommendation-platform.career.test.ts \
  src/lib/server/recommendation-platform.quality.test.ts \
  src/lib/server/resume-preparation.test.ts
npm run audit:unused
npm run audit:duplicates
```

After the fresh run, use the new warning locations to finish any remaining production assertions and unused declarations, then record dispositions for each remaining warning class. Do not close this audit item until lint, typecheck, focused tests, and repository unused/duplicate audits have been run successfully on the final branch head.
