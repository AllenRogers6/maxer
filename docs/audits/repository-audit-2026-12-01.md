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
- XML text decoding and career-page HTML decoding have different entity, CDATA, trimming, and whitespace semantics.
- JSON and text HTTP cache readers have different parsing, validator, TTL, response, and error contracts.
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
- `npm ci`: completed successfully, but npm reported **one high-severity dependency vulnerability**. The pasted output did not include the package/advisory details, so the affected dependency and remediation are not yet identified.
- `npm run lint`: exited successfully with **0 errors and 1,442 warnings** across 707 files. The largest warning classes were 475 non-null assertions, 329 awaits in loops, 176 unused variables/imports, 96 function-scope warnings, 86 mutating sorts, 78 explicit `any` annotations, and 65 map-spread performance warnings. This is a warning backlog, not a clean lint result. The cleanup also removed one now-unused `randomUUID` import introduced by deleting the interview-story wrapper.
- `npm run docs:check`: passed; 40 Markdown files had no unresolved local links or heading anchors.
- `npm run check`: failed with one TypeScript error in `enterprise-ats-adapters.test.ts`: an assertion still referenced the removed `mocks.html` property. The stale assertion was corrected to `mocks.htmlPages` in commit `28e375c85faa0deb2708916288b44206bf442e13`; a rerun is still required.
- `npm run audit:unused`: passed; Knip reported no issues.
- `npm run audit:duplicates`: passed; jscpd reported 56 clone groups, 665 duplicated lines (0.86% overall, 0.93% TypeScript), and 6,727 duplicated tokens (0.69%), across 414 analyzed files. This is below the 1.3% gate and is an improvement over the earlier 71 groups / 865 lines.
- Because `npm run verify` is an `&&` chain, the failed `npm run check` stopped verification before CLI tests, repeated tests, component-DOM tests, build, ATS/API/security tests, recovery rehearsals, desktop tests, or E2E tests. The manually invoked Knip and jscpd audits ran afterward and passed.

The 56 remaining clone groups in the pasted jscpd output are a fresh post-cleanup inventory. They still need individual semantic review; the 0.86% score is below the gate, not proof that all duplication is eliminated or justified.

No GitHub Actions workflows were triggered. The full verification chain and current security-advisory details remain outstanding.
 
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
