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

## Still open

- The 176 historical unused-variable/import warnings have **not** been individually triaged. Knip's prior clean result only covers unused exports/files/dependencies; it does not establish that local variables and imports are warning-free. The current Oxlint diagnostics are needed to identify the exact declarations.
- Remaining type assertions at external parser/adapter boundaries need an explicit decision rather than blanket removal: SQLite statement result typing and `parse5` document-node typing are examples.
- The rest of the warning classes (await-in-loop, mutable sort, function-scope, map-spread, and remaining miscellaneous warnings) have not had a repository-wide fresh pass.
- No current lint, typecheck, test, build, or runtime result is claimed. This environment did not run the repository's Node 26.13 toolchain.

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
