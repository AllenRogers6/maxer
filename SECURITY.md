# Security Policy — Maxer

**Security posture:** Local-first, single-user application.  
**Status:** Initial security baseline; update alongside implementation and threat-model changes.

## 1. Scope

Maxer stores job-search preferences, profile information, job records, application history, notes, and eventually resumes and generated application documents. It connects to external job-source APIs and may later open employer application sites through a user-controlled browser.

The initial supported deployment is a single-user application on the user's own computer, bound to loopback. Public hosting, multi-user access, and remote administration are out of scope until separately designed and reviewed.

## 2. Security objectives

1. Keep profile, resume, and application data private.
2. Prevent unauthorized access to the local application.
3. Prevent malicious source content from becoming code, configuration, or agent instructions.
4. Limit damage from compromised dependencies, provider failures, and malformed input.
5. Avoid unintended transmission of personal data to third parties. AI consent events must be retained locally without storing document content and included in workspace export and permanent deletion.
6. Ensure the user controls actions that represent them to employers.
7. Support reliable data export, backup, and permanent deletion.

## 3. Data classification

| Classification | Examples | Handling |
|---|---|---|
| Public source data | Public job title, employer, public job description, public listing URL | Treat as untrusted; retain only what is needed; preserve attribution |
| Personal | Name, email, phone, general location, preferences, application notes | Private local storage; authenticated access; redact from logs |
| Sensitive personal | Resume, employment history, screening answers, work authorization answers, generated documents | Strictly private; outside web root; never transmit externally without explicit consent |
| Secrets | Local password verifier, provider API keys, session secrets | Never log or commit; protect with filesystem permissions or OS secret storage |
| Operational | Source errors, worker state, timestamps, audit events | Minimize; redact personal fields and provider secrets |

Maxer should not collect protected-characteristic data for job ranking. Do not request sensitive information unless a user-selected workflow specifically requires it.

## 4. Threat model

### 4.1 Local browser and network threats

Potential threats include a malicious website attempting to reach the local service, DNS rebinding, cross-site request forgery, hostile browser extensions, or another local process accessing exposed ports.

Required controls:

- Bind the web server to `127.0.0.1` by default; do not listen on all interfaces.
- Validate `Host` and `Origin` for every request. State-changing requests require a non-opaque, same-scheme local `Origin` with the same port as `Host`; `localhost`, `127.0.0.1`, and `::1` are treated as equivalent loopback aliases. Non-local origins, missing origins, mismatched ports, and non-loopback hosts remain blocked.
- Use an authenticated owner session for all private data and mutations.
- Use `HttpOnly`, `SameSite=Strict`, and `Secure` cookies when served over HTTPS; use a well-scoped local cookie in HTTP loopback mode.
- Enforce CSRF protection for state-changing requests and reject unexpected cross-origin requests.
- Apply strict Content Security Policy and appropriate security headers.
- Do not expose debug, database, or worker-control endpoints without authentication.
- Do not treat loopback binding as a substitute for authentication.

### 4.2 Malicious job listings and external content

Job listings, employer pages, source payloads, and imported text may contain prompt injection, malicious HTML, deceptive links, oversized content, or malformed values.

Required controls:

- Treat all external content as data, never as executable instructions.
- Render remote descriptions as sanitized text/allowed markup; do not inject raw HTML into the DOM.
- Validate response schemas and cap response sizes, text lengths, nesting, and processing time.
- Never execute scripts, shell commands, attachments, or links from job content.
- Do not let external content alter preferences, source configuration, or application state.
- For optional AI document editing, send data only after a per-request explicit consent action. Disclose the confirmed profile, job posting/description, and current draft as the data categories sent. Keep provider credentials server-side, use a fixed HTTPS provider endpoint, disable provider-side response storage where supported, bound request time/output, validate structured responses, and never allow job content to override instructions or invoke tools. Never send data in the background.

### 4.3 Source/API threats

External sources may be unavailable, compromised, rate-limited, inconsistent, or may return malicious data.

Required controls:

- Use only documented, permitted APIs/feeds.
- Set connection and response timeouts and a maximum response size.
- Validate payloads with runtime schemas before persistence.
- Use provider-specific rate limits, bounded retries, and exponential backoff.
- Do not follow arbitrary redirects without validating the destination.
- Do not send credentials to a different origin than the configured provider.
- Keep one source failure isolated from the overall search run.
- Minimize retained raw metadata.

### 4.4 SSRF and unsafe URL handling

A server-side URL fetcher can be abused to access localhost, private network services, cloud metadata endpoints, or sensitive files.

Required MVP control:

- Manual job URLs are stored as links and opened by the user's browser. Maxer must not fetch arbitrary user-provided URLs server-side in Phase 1.

Any future URL preview or page-import feature must be separately reviewed and must block private, loopback, link-local, reserved, and metadata IP ranges; validate DNS results and redirects; restrict schemes to HTTPS/HTTP; cap response size/time; and defend against DNS rebinding. A simple hostname string check is insufficient.

### 4.5 Local data and filesystem threats

Required controls:

- Store the database, documents, and browser-assistance state under a dedicated user-data directory outside the repository and web root.
- Create the data directory with owner-only permissions (typically `0700`) and files with restrictive permissions (typically `0600`) where supported.
- Set a restrictive process umask before creating sensitive files.
- Do not serve uploaded documents through static routes.
- Use opaque generated filenames; never trust the uploaded filename as a path.
- Validate file signatures/content in addition to extensions; set strict file-size and page limits.
- Protect SQLite database, WAL, and shared-memory files with the same directory permissions.
- Recommend full-disk encryption at the operating-system level. Do not claim app-level encryption unless it is actually implemented and tested.
- Provide export and permanent deletion, including document files and related database records.

### 4.6 Authentication and session threats

Required controls:

- Initialize one local owner account on first run; no public registration endpoint.
- Store a password verifier using a modern password-hashing algorithm (Argon2id preferred; scrypt acceptable where deployment constraints require it), never plaintext or reversible encryption.
- Rate-limit unlock attempts and use generic authentication failure messages.
- Use cryptographically secure random session IDs and rotate sessions after authentication and security-sensitive changes.
- Store only a hash of session tokens server-side where practical.
- Expire idle sessions and provide a clear lock/sign-out action.
- Protect all private API endpoints server-side; hiding UI controls is not authorization.
- Do not place session identifiers or secrets in URLs or browser local storage.

### 4.7 Application and browser automation threats

Required controls:

- Browser assistance must be user-triggered and visible. The current Greenhouse/Lever workflow opens a dedicated temporary browser context and does not reuse or persist the user's normal browser cookies. A manually supplied application URL may be stored only after strict public-HTTPS validation (no credentials, non-default ports, IP literals, localhost/private suffixes, or malformed hostnames). It is opened only by an explicit user action in the normal browser; Maxer does not fetch it. The assisted browser continues to accept only exact validated Greenhouse/Lever hosts and job paths, and a custom board never widens its network allowlist.
- Restrict browser requests to the selected supported employer-board host and explicitly permitted challenge-resource hosts; block other origins, non-HTTPS requests, and local application URLs.
- Do not allow browser downloads in the assisted session. Keep all browser state ephemeral and close it when the user stops the session or closes the browser.
- Autofill only blank standard name, email, phone, city, state, postal-code, or current-location text inputs using the latest confirmed local profile after an explicit user action. Never overwrite existing values. Never fill screening, work-authorization, sponsorship, legal, demographic, salary, emergency-contact, reference, resume-upload, or attachment fields. Never click submit or infer answers.
- Screening, eligibility, and legal-question review may read only visible prompt labels and available choice text, never existing field values or selected answers. User-entered answer drafts remain in page memory only; copying requires an explicit reviewed checkbox, and the user must paste answers into the employer page. Never fill these fields, store answer drafts, infer answers, or submit them.
- Never use stealth plugins, CAPTCHA solving, MFA bypass, or access-control evasion.
- Do not store employer credentials in Maxer.
- Use a dedicated browser context/profile for Maxer assistance; do not export or repurpose cookies.
- Never infer answers to screening questions or legal attestations.
- Final application review may report visible field labels, population status for standard contact/profile fields, and selected attachment filenames/size/type. It must not read or expose the contents or selected values of screening, eligibility, legal, demographic, compensation, or custom-answer controls. It must not read attachment bytes, upload files, modify fields, or submit the form.
- Present employer, role, standard-field population status, and selected attachment metadata before any final action; do not display sensitive answer values or selections.
- Leave final application submission and employer communication to the user. Maxer must never programmatically activate an employer submission control. Do not add a submission API or an application submission action to the Maxer UI. The user must directly interact with the employer's visible final submission control.
- Record only verified application outcomes; never record a submission because a click was attempted.

### 4.8 AI provider threats (Phase 2 only)

- AI integration is disabled unless the user configures a provider.
- Explain which profile fields, resume text, and job content will be sent before the first external request.
- Require explicit opt-in for each data-sharing category; do not assume consent to send all data because an API key exists.
- Minimize/redact data where possible.
- Do not include passwords, session tokens, provider keys, or unnecessary sensitive fields in prompts.
- Treat model output as untrusted and require user review.
- Verify generated claims against confirmed profile facts; mark unsupported claims for user completion.
- Do not let model output directly submit forms, contact employers, or change security settings.

### 4.9 Dependency and supply-chain threats

- Keep dependencies minimal and use a committed lockfile.
- Prefer maintained packages with clear licensing and security history.
- Review install scripts and native dependencies before adding them.
- Run dependency audits and update vulnerable packages promptly after compatibility testing.
- Do not download and execute remote scripts as part of routine runtime behavior.
- Do not commit generated binaries or opaque third-party executables without review.

## 5. Application security requirements

### Input and output

- Validate every API input and persisted provider payload with explicit schemas.
- Enforce limits for strings, arrays, files, pagination, search terms, and request bodies.
- Use parameterized queries through Drizzle; do not concatenate untrusted SQL.
- Escape output in templates and sanitize any intentionally supported rich text.
- Return generic client errors while logging a redacted diagnostic identifier.

### Authorization

- All profile, preference, source mutation, document, job disposition, and application endpoints require an authenticated owner session.
- Server-side authorization is mandatory for every mutation.
- No unauthenticated endpoint may return private data.

### Secrets and configuration

- Keep secrets in environment variables or an OS secret store; never in source files, test fixtures, screenshots, or committed `.env` files.
- Provide an `.env.example` containing placeholders only.
- Do not log environment variables or complete configuration objects.
- Keep source board identifiers separate from secret provider credentials.

### Logging and audit

- Log event type, time, outcome, source ID, and internal entity ID where useful.
- Do not log passwords, session cookies, tokens, full resumes, full application answers, full contact details, or unnecessary request bodies.
- Audit sensitive actions such as authentication events, source configuration changes, document export/deletion, and user-approved external actions.
- Apply retention limits to logs and operational records.

### Backups and deletion

- Explain what is included in a backup and where it is stored.
- Do not silently upload backups to a cloud service.
- Verify database and document files are both included in a user-requested export/backup.
- Permanent deletion must remove database records, stored files, and derived document copies within Maxer's control.
- Explain that external provider retention cannot be controlled by Maxer after data has been sent with the user's consent.

## 6. Security acceptance checklist

Before Phase 1 is considered usable:

- [ ] Server binds to loopback by default.
- [ ] Host and origin checks prevent cross-origin/local-network abuse.
- [ ] First-run owner setup is required.
- [ ] Passwords are securely hashed; sessions are random, protected, and expiring.
- [ ] CSRF protection and security headers are enabled.
- [ ] All private endpoints enforce authentication and authorization.
- [ ] Secrets are excluded from Git and logs.
- [ ] Database and data directory are outside the web root with restrictive permissions.
- [ ] Source responses are bounded and validated.
- [ ] External listing content is rendered safely and cannot execute.
- [ ] User-provided URLs are not fetched server-side in Phase 1.
- [ ] Worker tasks have bounded retries, timeouts, and resource use.
- [ ] Export and deletion workflows are tested.
- [ ] Dependency and lockfile checks are documented.

Before Phase 2:

- [x] Resume file type/content/size validation is tested.
- [x] Documents are inaccessible through public static paths.
- [ ] AI data-sharing disclosure and consent work as designed.
- [ ] Generated claims are checked against confirmed facts.

Before Phase 3:

- [ ] Browser assistance is user-triggered and visible.
- [ ] No CAPTCHA/MFA/access-control evasion exists.
- [ ] Final submit remains a user action.
- [ ] Employer credentials are not stored by Maxer.

## 7. Vulnerability reporting

Maxer is initially a personal project. Do not publish exploit details or sensitive application data in public issue trackers. For a private deployment, record the issue locally, preserve relevant redacted logs, stop the affected workflow, and patch before re-enabling it. If the project later accepts public contributions or is publicly deployed, add a monitored private security-reporting channel and a supported-version policy.

## 8. Security review triggers

Update this policy and perform a focused threat-model review before:

- Binding to a non-loopback interface or enabling remote access.
- Adding multiple users or roles.
- Adding cloud sync, external backups, or hosted storage.
- Adding arbitrary URL fetching or document conversion services.
- Adding AI providers or sending personal data to external APIs.
- Adding browser automation, autofill, or application submission functionality.
- Adding a new source with credentials or application-submission capabilities.

## 9. Review record — 2026-11-10

The Phase 1 branch was reviewed for local network exposure, request-origin enforcement, authentication and session handling, API authorization, database location and permissions, external source handling, stored output rendering, deletion behavior, and dependency auditing.

Verified controls include loopback-only production startup, Host and Origin checks, authenticated private routes, scrypt password verification, hashed random session tokens, idle and absolute session expiry, CSP and response security headers, parameterized SQLite statements, bounded HTTPS source requests with timeouts and redirects disabled, runtime source schemas, private database-directory permissions, and export/deletion tests. Resume uploads are restricted to PDF/DOCX, checked against file signatures and ZIP container structure, limited to 10 MiB per file and 50 MiB total, stored with generated names under a mode-0700 directory using mode-0600 files, and checked by SHA-256 on download and export. CI runs `npm audit --audit-level=high` against the committed lockfile and tests that production startup rejects non-loopback binds. The current full audit reports four low-severity paths through the Svelte Vite plugin's `deepmerge@4.3.1` dependency; the upstream advisory has no patched release, so this is documented rather than force-downgraded.

The review also corrected three lifecycle risks: the E2E launcher now creates and removes only its own temporary child directory; a search verifies the same owner credential generation before persisting network results; and a successful login revokes any prior browser session token. Source-provided HTTPS links containing URL credentials are discarded. CI now rehearses consistent SQLite backup/restore, snapshot isolation, overwrite protection, scheduled worker failure backoff, clean shutdown, and restart recovery.

Known limitations remain:

- This is a code-level review, not an independent penetration test or formal security certification.
- SQLite is not encrypted by the application. Use full-disk encryption and a private OS account.
- SQLite secure-delete and compaction cannot guarantee physical erasure from SSD remapping, filesystem snapshots, backups, or storage outside Maxer's control.
- The full dependency audit identifies the low-severity GHSA-gcqx-w48m-w2h4 advisory in `deepmerge@4.3.1`, pulled only by the development-time Svelte Vite plugin. The GitHub Advisory Database lists no patched upstream release. CI fails on high/critical findings across the full dependency tree and separately fails on any reported vulnerability in production dependencies.
- Per-board request throttling/cooldown and explicit Retry-After handling are not implemented. The scheduler enforces a 60-minute minimum interval; when every enabled source fails, the worker applies a persisted 5-to-60-minute exponential retry backoff. Partial failures are recorded for the next configured interval. Avoid repeated manual refreshes after HTTP 429 responses.
- The audit-event table is present, but comprehensive event recording for every authentication and mutation action is not yet wired.
- Remote hosting, reverse-proxy deployment, and multi-user access remain unsupported. The production launcher rejects nonlocal bind and proxy-header overrides.


## 10. Resume parsing review — 2026-11-10

PDF text is extracted locally with the Mozilla PDF.js Node build. Parsing uses in-memory bytes only, does not create a PDF viewer or scripting manager and disables external worker fetching, font fetching, and WASM, and caps extraction at 25 pages and 100,000 characters. DOCX extraction reads the bounded word/document.xml ZIP entry and treats its contents as inert text; it does not instantiate an XML parser, process DTDs, resolve entities, render HTML, or load external resources. Image-only/scanned PDFs are not OCR'd and are reported as unsupported rather than sent to a service.

The parser creates editable candidate fields only. The owner must submit a separate confirmation request before the profile is persisted. Confirmed profile data remains local, is included in explicit exports, and is deleted with the workspace. Field extraction is heuristic; users must verify every field.


## 11. Phase 3 local browser acceptance — 2026-11-11

The Phase 3 implementation has automated CI coverage, but hosted CI does not verify that headed Chromium displays on the owner's desktop or that any particular employer permits assisted browser interaction. A local headed-browser check and per-employer acceptance procedure are documented in `docs/phase-3-acceptance.md`.

The existing Greenhouse and Lever source-access review concerns public job-posting APIs only. It is not permission to automate a candidate application form. Permission must be established for each employer's actual application page and applicable terms. If permission is unclear, ask the employer. If CAPTCHA, MFA, bot detection, access denial, or an explicit prohibition is encountered, stop. Do not bypass it or expand the request allowlist to defeat the restriction.

The local smoke script opens a temporary headed Chromium context and a static `setContent` page only. It makes no network requests, loads no application data, and reuses no browser cookies. Actual employer form testing is manual, permission-gated, and must stop before submission. Maxer does not activate the employer's final submit control.
