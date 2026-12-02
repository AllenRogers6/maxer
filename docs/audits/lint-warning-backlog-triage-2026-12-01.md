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
- **Non-null assertions:** Replaced the reported production-path assertions with guards or narrowed locals across PDF preview matrix access, text-diff matrix/token access, theme color parsing, browser-session ownership, form/question identity, application material/review state, resume evidence, local-AI metadata/vectors, recommendation scoring, job/source parsing, API owner IDs, and submission metadata. A subsequent source scan of the production files identified by the supplied lint output found no remaining non-null assertion operators in those paths. Test-only assertions remain for later fixture-by-fixture review.
- **Shadowing and maintainability:** Renamed nested values and extracted/narrowed helpers in cover-letter requirement expansion, interview-answer parsing, browser question capture, browser autofill mapping, plugin rule parsing, PDF font encoding, analytics date windows, CLI path resolution, and desktop command handling. Browser callbacks were kept isolated where serialized DOM context makes broad refactoring unsafe.
- **Mutating sorts:** Converted non-mutating ranking/list transformations to `toSorted()` across labor-market projections, career discovery, analytics, recommendation ranking, resume preparation, application question identities, source discovery, local-AI results, UI lists, CLI generation, and tests. This is a targeted subset of the 87 diagnostics; no blanket rewrite was applied to callers that intentionally need in-place ordering.

### Remaining review and verification

- **Await inside loops (329):** Do not apply Oxlint's generic `Promise.all()` suggestion mechanically. Streaming request bodies require sequential reads for backpressure and size enforcement; browser workflows depend on ordered inspect/click/validate transitions; mail protocols are request-response state machines; and bounded PDF/model processing can depend on sequential resource use. These are valid reasons to retain serial awaits. The remaining diagnostics still need a fresh post-cleanup location-by-location review to distinguish those cases from independent work that can safely run concurrently.
- **Function-scope warnings (96):** Some helpers can move to module scope, but others intentionally remain local to serialized browser callbacks, tests, or routines that share state. The full set has not yet been dispositioned.
- **Map-spread warnings (65):** Most represent intentional copy-on-write transformations. Replacing them with `Object.assign` would mutate the source object and may change reactive-state or snapshot behavior. Keep these unless a pure explicit mapping or a demonstrably safe mutation can be justified.
- **Remaining shadowing/sort/miscellaneous warnings:** The source edits above cover the specific reported cases inspected, but only a new lint run can establish the residual count and reveal any missed locations.
- **Verification is pending:** No post-remediation `npm run lint`, `npm run check`, focused Vitest, build, Knip, or jscpd result is claimed. The repository requires Node 26.13 or newer; this environment did not execute that toolchain.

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

Use the fresh Oxlint output to finish the unused-variable/import triage first, then review any newly reported unsafe assertions. Do not close this audit item until the fresh lint run, typecheck, and focused tests pass and the remaining warnings have documented dispositions.
