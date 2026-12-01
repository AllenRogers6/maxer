# Repository audit — 2026-12-01

## Status

The repository-wide source inventory and targeted static review described here were completed on `main` through commit `05abb1eda049a1dca7b404c7a5829cee74981a79`. A local verification run was then performed on that commit; its findings and the follow-up source fix in `28e375c85faa0deb2708916288b44206bf442e13` are recorded below.

**Release acceptance is not complete.** The audit refactors below have not been revalidated with the user's local Node/native toolchain after the latest commits. No GitHub Actions workflows were triggered. Native packaged-app launches, hands-on screen-reader/visual review, and a real employer ATS workflow remain unverified.

This report separates source-review results from runtime evidence. It is not a claim of formal verification or an independent penetration test.

## Inventory covered

The recursive Git tree at the audited base contained 951 tracked files and the following relevant implementation/test surfaces:

| Surface | Inventory |
| --- | ---: |
| Test/spec files | 203 |
| API route handler modules (`+server.ts`) | 189 |
| API route test files | 37 |
| Non-test server TypeScript modules | 158 |
| Non-server `src/lib` TypeScript modules | 25 |
| Non-API route TypeScript modules | 32 |
| Svelte components/pages | 52 |
| Script JS/MJS/TS files | 34 |
| Desktop JS/MJS/CJS files, including tests | 12 |
| Browser-extension JavaScript files | 2 |
| SQL migrations | 140 |

The migration files are contiguous from `0001_initial.sql` through `0140_resume_builder_academic_templates.sql`; each file is registered exactly once in the migration list, with no missing or stale registrations.

The additional implementation surfaces inspected included the Python browser worker and its tests, the PDF-font preparation script, root build/test configuration, the example plugin, desktop main/preload/runtime code, browser-extension background/popup code, API routes, and the Svelte pages/components.

## Methods and limits

- Reviewed the historical Knip 6.49 audit artifact. Its `knip.txt` output was empty, with no unused-file/export/dependency findings.
- Retrieved and reviewed the historical jscpd report and its clone inventory rather than relying only on the summary percentage.
- Checked the SQL migration inventory against the runtime registration list.
- Scanned all 158 non-test server TypeScript modules for declaration-only private named functions; extended the same conservative check to the non-server library and route modules. Scanned the relevant scripts, desktop, extension, Python, and Svelte function declarations for obvious declaration-only helpers.
- Searched for deprecation markers, TODO/FIXME markers, unsafe dynamic execution patterns, and legacy compatibility paths, then traced candidate identifiers to callers/tests before changing code.
- Reviewed API authentication/validation patterns and the security-critical source, vault, extension, plugin, import, and browser-egress boundaries.
- Used the API route inventory guard and existing API/E2E/security test suites as evidence, while explicitly treating direct handler invocation as weaker than a positive valid-request/persisted-state contract.

The private-helper scan is a conservative heuristic, not a compiler-grade whole-program dead-code proof. It catches named private function declarations that are referenced only at their declaration; it does not prove the absence of every unreachable branch, unused arrow-function variable, dynamically referenced symbol, or semantically redundant path. Knip complements this by checking exports/files/dependencies. Neither tool alone proves there are no defects.

## Findings and changes committed to main

### Unused and obsolete code

Removed 14 confirmed declaration-only helpers:

- Browser-profile metadata/cleanup helpers.
- Vault password-rotation wrapper.
- Recommendation semantic-map and token wrappers.
- Local-AI model recommendation wrapper.
- AI-provider configuration wrapper.
- Unused approved-source HTML wrapper.
- Obsolete Junkie option-ID selector.
- Interview-story UUID wrapper.
- Plugin-enable wrapper.
- Unused source response-body reader.
- Unused extension-level text sanitizer (the separately serialized page-context sanitizer remains).
- Unused application-review Svelte wrapper.

Also removed the now-unused browser-profile import and the dead AI response test mock. Names were searched across the repository before removal; compatibility behavior was not removed merely because it contained an old/legacy identifier.

### Duplicate implementation and correctness fixes

The review identified and consolidated these repeated implementation paths:

| Area | Action |
| --- | --- |
| Employer WDC discovery import | Both import routes now use one transaction/upsert implementation. The consolidation fixes inconsistent behavior for lower-count snapshots within a release and posting-count resets across releases; a regression test covers both cases. |
| Resume export and saved-document validation | Shared content and section schemas are now used by both endpoints. Different section-count and payload-size limits remain endpoint-specific. |
| Employer upload field matching | Matching and live selector resolution now share one unique-identity matcher while keeping their separate accessibility/context fallback behavior. |
| Browser control values | Playwright and Nodriver use one shared control-value extractor. |
| Application question identity | Reused identity signals and identity inputs across normal browser question grouping and Junkie discovery/capture passes. |
| External AI response handling | Shared compatible-provider response validation preserves draft-specific error text. |
| Source robots policy | Feed and career-page requests share request-budget, pinned-request, robots parsing, evidence, and status validation while retaining endpoint-specific messages. |
| Source search query assembly | Adzuna/USAJOBS search query-location construction is shared. |
| Federated tombstones | Job and source tombstones share the same timestamp-window validation. |
| Browser submission gate | Both gate-arming paths share Promise/resolver initialization. |

The WDC import difference was a functional defect, not merely a style issue. The other changes remove duplicated logic without collapsing distinct endpoint contracts or browser-page execution contexts.

### Duplicate groups intentionally retained

The historical jscpd report identified 71 clone groups and 865 duplicated lines. All reported groups were reviewed by category. The remaining similarities were retained when consolidation would obscure or change behavior:

- Serialized page callbacks must be self-contained; they cannot freely depend on module-scope helpers after serialization into an employer page. Provider selectors and DOM contexts also differ.
- API routes have different authentication scopes, request schemas, limits, response status/messages, and side effects. Replacing those contracts with a generic route framework would increase coupling and reduce clarity.
- Database tables with similar columns represent different entities and ownership/lifecycle semantics.
- XML text decoding and career-page HTML decoding share named/numeric entity decoding; CDATA removal, non-breaking-space handling, trimming, and whitespace normalization intentionally remain wrapper-specific.
- JSON and text HTTP cache readers share conditional-request validators and 304 metadata refresh; JSON parsing, max-age caching, raw-text content type, and error contracts remain distinct.
- External and extension bulk imports differ in permissions, disposition/analytics, token handling, and side effects.
- Plugin inspection is intentionally side-effect-free; plugin installation consumes an inspection grant and changes persisted state.
- Vault unlock and reauthentication use overlapping input shapes but intentionally trigger different authorization transitions.

The previous jscpd result is not a current post-refactor measurement. See the corrected baseline note in `docs/testing.md`.

### Legacy and deprecated paths

No clearly obsolete exported `@deprecated` API or unused compatibility implementation was identified in the reviewed paths. References to older assessment records, preference keys, plugin JSON manifests, vault backup versions, SQLCipher compatibility, and credential-manager formats have active fallback/migration roles or tests. Those were retained to avoid breaking existing user data. Any future removal should include a data migration or an explicit compatibility sunset.

## Security review

Reviewed the implementation and available tests for:

- Session setup, password verification, throttling, session secret hashing/expiry, cookie policy, logout/revocation, and mutating-request origin checks.
- Vault unlock/re-authentication and secret reveal authorization; list/status responses and backup paths should not disclose stored secrets.
- Public fetch SSRF defenses: HTTPS normalization, DNS resolution, rejection of non-public IPs, address pinning, TLS host validation, redirect validation, timeouts, and bounded responses.
- Browser egress proxy host/connection/header/time limits.
- Browser-extension token authentication, individual permission scopes, and revocation behavior.
- Plugin archive traversal/size/symlink validation, owner/digest-bound inspection grants, one-time token use, and inspection without installation side effects.
- External import bearer-token validation and bounded request-body handling.
- Browser submission payload gating and uncertain-outcome safeguards.

This is a source review supported by existing regression tests. It is not an independent penetration test, and it does not establish that every authorization path has been exercised against a running application.

## API and test coverage assessment

The API inventory contains 189 handler modules and 37 route test files. The route coverage guard checks that route modules are imported and exported methods are invoked. It is an inventory guard, **not proof of full positive behavioral coverage**.

The existing tests add stronger behavior checks in selected high-risk areas: unauthenticated API access, auth/session lifecycle, vault authorization/reveal, browser-extension scopes/revocation, plugin inspection/install/storage, external import authorization, source-access policies, application lifecycle/recovery, local AI settings, resume/CV documents, and document exports. Existing Playwright coverage also checks primary authenticated navigation and responsive/keyboard behavior.

Residual gap: no current report proves that every one of the 189 handlers has a valid-request, response, and persisted-state test. Treat the route inventory as complete for discovery/invocation, not as 100% endpoint behavior coverage.

## Validation evidence

The user ran the following commands locally on `main` commit `05abb1eda049a1dca7b404c7a5829cee74981a79`:

- `git pull --ff-only`: already up to date.
- `npm ci`: completed successfully, but npm reported **one high-severity dependency vulnerability**. The first pasted output omitted its details; a later local npm audit excerpt identified the affected ws package and advisory (see the follow-up evidence below).
- `npm run lint`: exited successfully with **0 errors and 1,442 warnings** across 707 files. The largest warning classes were 475 non-null assertions, 329 awaits in loops, 176 unused variables/imports, 96 function-scope warnings, 86 mutating sorts, 78 explicit `any` annotations, and 65 map-spread performance warnings. This is a warning backlog, not a clean lint result. The cleanup also removed one now-unused `randomUUID` import introduced by deleting the interview-story wrapper.
- `npm run docs:check`: passed; 40 Markdown files had no unresolved local links or heading anchors.
- `npm run check`: the first run failed because enterprise-ats-adapters.test.ts still referenced the removed mocks.html property. Commit 28e375c85faa0deb2708916288b44206bf442e13 corrected it to mocks.htmlPages; the follow-up local log at a454e46 then reported **0 errors and 0 warnings**.
- `npm run audit:unused`: passed; Knip reported no issues.
- `npm run audit:duplicates`: passed; jscpd reported 56 clone groups, 665 duplicated lines (0.86% overall, 0.93% TypeScript), and 6,727 duplicated tokens (0.69%), across 414 analyzed files. This is below the 1.3% gate and is an improvement over the earlier 71 groups / 865 lines.
- Because `npm run verify` is an `&&` chain, the failed `npm run check` stopped verification before CLI tests, repeated tests, component-DOM tests, build, ATS/API/security tests, recovery rehearsals, desktop tests, or E2E tests. The manually invoked Knip and jscpd audits ran afterward and passed.

## Follow-up local verification (December 1, 2026)

A second local log was supplied against main at a454e46dd3dfdd6a4f219e4907dd44cae16b3dd4, before the corrective commit in this audit. It adds the following evidence:

- docs:check: passed; all 40 Markdown files and heading anchors resolved.
- check: passed; svelte-check reported 0 errors and 0 warnings.
- test:cli: passed, 14/14 tests.
- test:twice: the first Vitest run reported 1,908 passing and 7 failing tests across 188 files. Because the first run failed, the second Vitest run did not start.
- The two noisy employer-discovery errors in the test output were expected interruption/corrupt-shard fault injections; the employer-discovery recovery test itself passed.
- npm audit: identified high-severity GHSA-37g9-w4hg-h9qr in ws 8.21.0. The only lockfile parent was happy-dom, so this was a development/test dependency, not a direct production dependency. The affected range is >=8.0.0 <8.23.0; the lockfile is now updated to ws 8.23.1 in commit a338fbf6f42acde389713d756148e091c9da96da. The clean-install and audit result after this lockfile change remain to be confirmed locally.

The seven Vitest failures were traced to concrete test or contract defects and corrected in a338fbf6f42acde389713d756148e091c9da96da:

1. The answer-draft GET test expected success in a fresh workspace whose Vault was locked. The API correctly requires Vault unlock before returning decrypted screening answers. The test now initializes and unlocks its isolated Vault, then locks it during cleanup; the access control is unchanged.
2. The API route coverage scanner's import regex consumed unrelated imports before the first route import, falsely marking accounts/+server.ts [GET] uncovered. The regex now stops at the import's closing brace.
3. Resume profile validation omitted profile-only identity fields and phoneCountry, despite those fields being part of the profile model and API payloads. The schema now accepts them with empty defaults, restoring manual profile edits, extraction confirmation, and the expected 404 for a missing uploaded resume.
4. Versioned-document no-op detection compared raw JSON strings. Equivalent content serialized with different property order/whitespace could incorrectly create a new revision. It now compares normalized JSON values, with a regression test.
5. A browser attachment test asserted the name of a helper that had already been replaced by employerFileInputIdentity. Its source assertions now target the current helper and attributes.

This commit is a source-level correction only; **none of these fixes has yet been validated by a post-commit local run**. The supplied log stops at the first Vitest failure, so component-DOM, build, ATS, API/security, recovery, worker, desktop, E2E, and the second Vitest pass are still unverified.

### Semantic disposition of the 56-group jscpd inventory

The user-supplied jscpd report contained 56 clone groups and 665 duplicated lines (0.86%). Each reported pair was reviewed against the current source. Seven groups were consolidated through narrow shared helpers (9, 12, 13, 40, 47, 49, and 54); one additional group (42) benefits from the same schema consolidation already counted in group 40. The other groups remain intentionally separate because they are page-serialized callbacks, route-local security/validation boundaries, distinct entity schemas, or workflows with different side effects. The table preserves every original group number.

| Group | Disposition | Semantic finding |
| ---: | --- | --- |
| 1 | Retained | Selected combobox values are extracted in separate serialized employer-page callbacks; module-scope helpers are not available inside those callbacks. |
| 2 | Retained | Native/custom control discovery runs in separate serialized page callbacks with callback-local DOM context. |
| 3 | Retained | Field container and accessible-label extraction is repeated in different page-evaluation contexts. |
| 4 | Retained | Progress and review callbacks inspect related controls but build different state and field descriptors. |
| 5 | Retained | The calls intentionally differ between single-choice and multi-select mode, including their route-specific fallback messages. |
| 6 | Retained | Step and repeater identity detection is duplicated inside two separately serialized DOM scans. |
| 7 | Retained | Descriptor fields are populated from different control representations; keeping the page callback self-contained avoids serialization hazards. |
| 8 | Retained | Native and custom-control scans use different selectors and descriptor contracts despite sharing repeater metadata logic. |
| 9 | Consolidated | Browser question grouping and Junkie discovery now use one pure helper to build structural identity signals. |
| 10 | Retained | Visible validation-message discovery sits in separate serialized DOM callbacks with different control/container state. |
| 11 | Retained | Resume tailorings and cover letters are distinct tables with separate constraints, indexes, revision relationships, and lifecycle identity. |
| 12 | Consolidated | XML and career HTML now share named/numeric entity decoding; CDATA stripping, non-breaking-space handling, and trimming remain wrapper-specific. |
| 13 | Consolidated | JSON and text fetches now share ETag/Last-Modified setup and 304 metadata refresh; JSON parsing/TTL and raw-text content-type behavior remain distinct. |
| 14 | Retained | Accounts and applications share route scaffolding, but their payloads, list models, and creation semantics are different. |
| 15 | Retained | Account creation and custom-board registration have separate validation and persistence contracts. |
| 16 | Retained | Manual job creation and connected-account creation have different asynchronous and domain side effects. |
| 17 | Retained | Source registration includes source-kind detection and source policy semantics absent from account creation. |
| 18 | Retained | Account PATCH and custom-board PATCH share the request envelope but update different entities and return different not-found contracts. |
| 19 | Retained | Account PATCH and custom-feed PATCH have different schemas and persistence behavior. |
| 20 | Retained | Document improvement and resume-builder rewriting have different AI inputs, confirmed-profile requirements, and consent boundaries. |
| 21 | Retained | AI document consent and explicit credential-handoff confirmation authorize unrelated external-data operations. |
| 22 | Retained | Credential-provider link creation has vault/account/URL validation and persistence distinct from document improvement. |
| 23 | Retained | Custom-feed testing performs public-feed URL and format validation; the AI route handles document data and explicit consent. |
| 24 | Retained | Source-snapshot purge is a destructive retention operation with a fixed 30/90/365-day schema; it must remain visibly separate from AI consent. |
| 25 | Retained | Recommendation event batches have event-count, feature-vector, and dwell-time constraints plus analytics writes. |
| 26 | Retained | Recommendation feedback records a constrained reason and changes preference suggestions; its contract differs from document improvement. |
| 27 | Retained | Bulk source-policy approval requires owner-review confirmation and per-source HTTPS evidence and permission bounds. |
| 28 | Retained | Master-password changes enforce a stronger minimum length and invoke vault credential rotation, not AI processing. |
| 29 | Retained | Vault data-key rotation additionally requires a recovery key; its encryption lifecycle must remain separate. |
| 30 | Retained | Adapter create and update are separate POST/PATCH operations; update adds path-ID validation and mapping configuration. |
| 31 | Retained | Workflow preferences and search preferences have different schemas, consumers, and cache behavior. |
| 32 | Retained | Application PATCH and browser-assistance URL registration validate different entities; the latter enforces a public HTTPS page URL. |
| 33 | Retained | Application lifecycle updates and interview-preparation persistence use separate contracts. |
| 34 | Retained | Job disposition accepts a fixed state and may emit analytics; application PATCH supports a different partial update model. |
| 35 | Retained | Browser URL registration and resume page planning validate unrelated URL versus page-count/template contracts. |
| 36 | Retained | Interview preparation data and custom-feed permission overrides have different schemas and security meaning. |
| 37 | Retained | Interview preparation and offer evaluation are different workflows; offer evaluation includes compensation and negotiation constraints. |
| 38 | Retained | Interview notes and versioned cover-letter saves have different persistence/version and final-review requirements. |
| 39 | Retained | Plugin storage is key/value data scoped to a plugin; interview preparation uses a fixed structured document. |
| 40 | Consolidated | Cover-letter and resume-tailoring updates now share a strict version envelope; their supplied content schemas remain separate. |
| 41 | Retained | Cover-letter saves require version/review handling, while plugin storage writes a plugin-scoped key/value pair. |
| 42 | Partially consolidated | The shared update envelope is now a single schema factory; route-specific validation messages, confirmation gates, and document persistence remain local. |
| 43 | Retained | Versioned cover-letter confirmation and source access-policy mutation have different authorization and persistence semantics. |
| 44 | Retained | Custom-feed permissions require a full capability set; source permissions permit a bounded non-empty subset. |
| 45 | Retained | Saved-feed preview loads persisted configuration and records a check result; feed testing validates an unsaved request and does not mutate a saved feed. |
| 46 | Retained | Source-snapshot purge and recommendation-signal reset have distinct inputs and destructive effects. |
| 47 | Consolidated | The single and bulk browser-extension endpoints now reuse one identical per-job Zod schema; their single/batch envelopes and 50-item limit remain route-specific. |
| 48 | Retained | Extension and external imports use different authentication (scoped revocable extension connection versus bearer token) and intentionally different post-import side effects. |
| 49 | Consolidated | Extension and external bulk imports now share the pure imported/rejected summary and 201/422 status calculation; item-level writes remain distinct. |
| 50 | Retained | External single and bulk imports have different body-size limits, payload envelopes, and result contracts. |
| 51 | Retained | Plugin inspection is side-effect-free; installation consumes an inspection ticket and persists plugin state. Combining the routes would blur this security boundary. |
| 52 | Retained | Search preferences and scheduler configuration have unrelated schemas and mutations despite identical request scaffolding. |
| 53 | Retained | Search preferences and source-access defaults affect separate subsystems and retain independent validation. |
| 54 | Consolidated | Profile save and extraction confirmation now share the explicit reviewed:true payload gate and marker removal; their profile schemas and persistence operations remain distinct. |
| 55 | Retained | Repeated skill confirmation and resume evidence-snippet creation have different data models and side effects. |
| 56 | Retained | Vault unlock changes the vault's unlocked state; reauthentication grants a short-lived authorization window. Shared input shape does not imply shared behavior. |

The 56/665 figure is the pre-consolidation measurement, not the expected result after these changes. Re-run `npm run audit:duplicates` locally to record the new count. A lower clone percentage is not a requirement to abstract route boundaries or serialized page callbacks.

No GitHub Actions workflows were triggered. The latest semantic-review refactors require local re-verification; platform and manual acceptance items remain outstanding.
 
### User-reported validation boundary

The user subsequently reported that all checks, including `npm run test:backup-restore`, passed after the backup-header fix on commit `a3a82920853a2b848d042f62ced772a1ef369ea5`. That result predates the semantic-review commits, so the new helper/schema changes and the refreshed Knip/jscpd measurements still require a local run before being called verified.

## Remaining acceptance work

1. Pull the latest `main`, reinstall from the lockfile, and run the full local validation suite plus current Knip/jscpd audits.
2. Run targeted regression suites for employer-board discovery, resume export/saved-document APIs, AI document assistance, browser-driver/payload gating, browser attachments/question identity, source robots/public fetching, and cluster tombstones.
3. Exercise an authorized ATS sandbox workflow end-to-end, including autofill, required/unsupported fields, manual review, attachment upload, exact payload verification, and the final user-controlled submission boundary. Do not submit to a real employer unintentionally.
4. Verify packaged Electron install and launch on Linux, Windows, and macOS. Unit tests and successful packaging alone do not prove native launch.
5. Complete manual keyboard, focus, screen-reader, and visual acceptance across light/dark themes and narrow viewports.
6. Arrange an independent security assessment before representing the project as penetration-tested.

### Local verification commands

```bash
git pull --ff-only
npm ci
npm run check
npm run lint
npm run verify
npm run audit:unused
npm run audit:duplicates
```

After those pass, run the focused suites above if `verify` does not already execute them. Record the resulting Knip/jscpd report and attach platform/manual acceptance evidence before closing release acceptance.
