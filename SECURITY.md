# Security Policy — Maxer

## Reporting a vulnerability

Do not open a public issue or pull request containing exploit details, credentials, tokens, private URLs, or personal data. Use **Report a vulnerability** from the repository's **Security** tab when private vulnerability reporting is available. If that option is unavailable, contact a repository maintainer privately through GitHub and ask for a secure reporting channel.

A useful report includes the affected commit or version, impact, prerequisites, concise reproduction steps, and relevant sanitized logs. Use synthetic data; do not attach a real workspace database, resume, browser profile, or secret.


**Security posture:** Local-first, single-user application with external job-source and employer integrations.  
**Status:** Local authentication, encrypted credential storage, persistent account-scoped browser profiles, source ingestion, and supervised browser-assistance workflows are implemented. Playwright is the supported default; the opt-in nodriver worker remains experimental. Production readiness still requires destination-specific permission evidence, live provider/browser acceptance, licensing review, and independent security reviews of the vault and browser-profile handling.

## 1. Scope

Maxer stores job-search preferences, profile information, resumes, generated documents, application history, notes, account records, encrypted website credentials, and encrypted account-scoped browser-profile snapshots. It connects to external job sources and supports permitted candidate application workflows through documented APIs or visible browser sessions. Automated submission is disabled by default and remains destination-permission- and per-application-approval-gated.

The initial supported deployment is a single-user application on the user's own computer, bound to loopback. Public hosting, multi-user access, and remote administration remain out of scope until separately designed and reviewed.

## 2. Security objectives

1. Keep profile, document, account, credential, and application data private.
2. Prevent unauthorized access to the local application, secret vault, and browser profiles.
3. Prevent malicious job content from becoming code, configuration, or agent instructions.
4. Limit damage from compromised dependencies, provider failures, malformed input, and hostile websites.
5. Avoid unintended transmission of personal data to third parties.
6. Ensure users authorize actions that represent them to employers.
7. Enforce destination permissions; never circumvent access controls or anti-automation systems.
8. Support reliable encrypted backup, export, recovery, and permanent deletion.

## 3. Data classification

| Classification | Examples | Handling |
|---|---|---|
| Public source data | Public title, employer, description, posting URL | Untrusted input; preserve attribution; honor source retention rules |
| Personal | Name, login email, phone, location, preferences, application notes | Private local storage; authenticated access; redact from logs |
| Sensitive personal | Resume, work history, screening answers, generated documents, application form data | Strictly private; outside web root; no external transmission without consent |
| Secrets | Website passwords, vault key, recovery key, API keys, session cookies, browser profile state | Encrypt at rest; isolate; never log, commit, or export in plaintext |
| Operational | Source errors, worker state, timestamps, audit events | Minimize; redact secrets and personal values |

Do not collect protected-characteristic data for job ranking. Request sensitive answers only where a user-selected application requires them.

### Resume and cover-letter AI processing

External AI requests require explicit per-request consent. Maxer sends only the relevant evidence fields and editable document sections; contact details and protected document fields are reattached locally. Resume requests do not include search results. The Responses API request sets store=false. Each request records provider, model, document identifier, data categories, ordered request hashes, outcome, and completion time. The user can review this metadata in Preferences. Resume summaries, each experience bullet, and cover-letter prose are validated before display for changed numeric facts, unsupported tools and proper nouns, seniority or leadership assertions, structural changes, and suspicious length growth. A distinct factual-audit request then requires exact profile-evidence quotations for each material claim; deterministic checks confirm the quotes exist and overlap the claims. This second pass uses the configured provider and is not an independent model or proof of truth. Users must review every suggested change.

Job descriptions and search snippets are untrusted input. Maxer normalizes HTML entities, percent-encoding, selected Unicode confusables, control characters, and encoded payloads before filtering common instruction-override patterns; remaining source text is still treated as inert quoted data in model instructions. This is defense in depth, not a complete prompt-injection solution. External providers still receive the explicitly consented content and process it under their own terms.

AI career-resource discovery is separately opt-in for each search. It sends only the selected occupation title, the user's resource-search query, and public search-result snippets to the selected search service and configured AI provider; it does not send resume, profile, contact, or application data. Local SearXNG requests are restricted to the configured loopback endpoint. Tavily and Brave Search requests use server-side environment keys and a pinned public HTTPS transport; keys are never returned to the browser. Search-result URLs are restricted to HTTPS public destinations and are not fetched by Maxer. Result titles, snippets, and model categorizations remain untrusted: AI may only classify and rank supplied result IDs, while original result links and titles stay tied to the search response. Pricing labels are derived from available search evidence and remain unknown when evidence is insufficient. Results are shown for user review and are never saved automatically. External API terms, retention, quotas, and charges are controlled by each provider.

Tailored resumes and cover letters retain a source-profile snapshot for provenance. Preferences can purge those duplicate snapshots older than 30, 90, or 365 days. Purging is irreversible for the copies: generated document text and revisions remain, while AI editing for affected documents is disabled. Application-linked exports record the selected document version, format, file SHA-256, byte length, and export time. These records document downloads; they do not attest that an application was submitted.

## 4. Threat model and required controls

### 4.1 Local browser and network threats

Potential threats include malicious sites attempting to reach the local service, DNS rebinding, CSRF, hostile browser extensions, local port exposure, and other processes reading private files. The browser-profile archive and local IPC worker are security-sensitive and remain subject to independent review.

- Bind the web server to 127.0.0.1 by default.
- Validate Host and Origin on every request.
- Require an authenticated owner session for all private data and mutations.
- Use secure, HttpOnly, SameSite cookies and CSRF protection as appropriate.
- Maintain strict CSP and response security headers.
- Do not expose debug, database, vault, or worker-control endpoints without authorization.
- Do not treat loopback binding as a substitute for authentication.

### 4.2 Malicious listings and external content

Job listings and employer pages may contain prompt injection, malicious HTML, deceptive links, oversized content, or malformed values.

- Treat external content as data, never executable instructions.
- Render posting descriptions safely; do not inject untrusted raw HTML.
- Validate schemas and cap response size, text length, nesting, pagination, and processing time.
- Never execute scripts, shell commands, or attachments from job content.
- External content must not alter preferences, source policy, account credentials, or application state.
- AI processing must treat job content as untrusted and require user review.

### 4.3 Source access and crawling threats

Sources may be unavailable, compromised, rate-limited, or restricted. A custom URL can also target private services.

- Use documented, licensed, partner, or otherwise permitted sources only.
- Review applicable terms, robots directives, retention, attribution, source limits, and permitted operations before enabling a crawler. The source-access registry stores review status and operation-level grants; missing, unreviewed, expired, restricted, or revoked grants deny automated retrieval.
- Public visibility alone is not authorization to scrape, retain, republish, or automate.
- Use an identifiable request policy, bounded timeouts, response sizes, pagination, concurrency, and provider-specific rate limits.
- Revalidate every redirect. Resolve DNS and reject loopback, private, link-local, reserved, and metadata IP ranges on every hop; defend against DNS rebinding.
- Require HTTPS for custom source fetches unless a separately reviewed provider agreement requires otherwise.
- Validate MIME type and payload schema; preserve source attribution.
- Stop on 401, 403, 429, CAPTCHA, bot challenge, access denial, or explicit restriction. Respect Retry-After; do not use proxy rotation or other techniques to regain denied access. A user-enabled local Tor connection is permitted for assisted browser sessions only, for network privacy and never as a way to regain access after a restriction. Background source crawling does not inherit the browser's Tor route.
- Never use undocumented private endpoints, login-only page crawling, or access-control bypass.

### 4.4 SSRF and unsafe URL handling

Arbitrary server-side fetching can expose localhost, private network services, cloud metadata endpoints, or files.

- Existing manual job URLs are stored and opened by the user's browser; they are not blindly fetched server-side.
- The public-page collector validates HTTPS destinations, pins public DNS answers, rejects redirects and cross-host links, bounds response sizes/timeouts/pages/requests, checks robots rules, and stops on access challenges or denials. Source permissions are required before collection.
- Custom source configuration must be tested before activation. Do not let a user-supplied hostname bypass network policy.

### 4.5 Local data, vault, and filesystem threats

- Store database, resumes, vault data, and browser profiles under a dedicated private user-data directory outside the repository and web root.
- The account manager stores platform and ordinary metadata (display name, optional account identifier, notes, and user-managed status); account identifiers entered there are plaintext metadata. A Connected label is not verified authentication. The separate vault stores optional credential usernames and passwords together as authenticated ciphertext in `vault_credentials`, linked to an account and deleted with it.
- Use owner-only directory/file permissions (typically 0700/0600) and restrictive process umask.
- Validate file signatures and enforce file size/page limits.
- Protect SQLite database, WAL, and shared-memory files with the same directory permissions.
- The current SQLite workspace is not application-encrypted. Recommend full-disk encryption; do not claim otherwise.
- The implemented vault encrypts optional credential usernames and passwords together using AES-256-GCM, fresh 96-bit nonces, 128-bit tags, versioned envelopes, and account-bound additional authenticated data. A random 256-bit data key is wrapped using scrypt (N=131072, r=8, p=1) for the master password and HKDF-SHA256 for an independent random 256-bit recovery key. The Node.js built-in cryptographic primitives are used. Independent cryptographic review remains required before production.
- Never store a master password or plaintext vault key with the vault. Separate the local owner login verifier from the vault encryption key.
- Maxer session inactivity locking is configurable independently from the vault. The browser enforces the timeout across open tabs using a non-sensitive last-activity timestamp, and the server independently rejects idle sessions. Never disables only inactivity locking; the 12-hour absolute session expiry and logout remain in force.
- Unlocking the vault is separate from owner login. Reveal/copy/export/delete require master-password or recovery-key authentication within the previous 60 seconds. The vault inactivity-lock period is configurable in Settings and defaults to five minutes; choosing Never disables only the inactivity timer. Logout and explicit locking still lock the vault; clipboard clearing is attempted after 30 seconds when browser permissions allow.
- Browser profiles contain cookies and reusable authentication material. Isolate by user and destination account; protect at rest; prevent concurrent access; provide lock/disconnect/delete controls.
- Treat temporary decrypted working profiles as sensitive. Ensure orderly shutdown, cleanup, and crash recovery are reviewed and tested.
- Vault backup export is explicit and encrypted using a key derived from the recovery key. The archive contains credential ciphertext, encrypted browser-profile snapshots, and encrypted reusable application-answer records alongside wrapped key material; it never contains plaintext passwords, screening answers, cookies, or the recovery key. Ordinary JSON workspace exports exclude the reusable-answer library; users must use the separately encrypted Vault archive to transfer reusable answers.
- Permanent deletion must remove application-owned records, documents, vault entries, and browser profiles while explaining filesystem snapshot/SSD limitations.

### 4.6 Authentication and session threats

- Initialize one local owner account; no public registration.
- Store the owner password using a modern password-hashing function (scrypt is currently used; Argon2id is preferred where compatible).
- Rate-limit unlock attempts and use generic errors.
- Use cryptographically secure random session identifiers, rotate them after authentication, store only hashes server-side where practical, and expire idle/absolute sessions.
- Never place session identifiers or secrets in URLs or browser local storage.
- Vault unlock is a separate secret-management operation. Do not assume application login alone authorizes permanent secret reveal/export.

### 4.7 Browser and application automation threats

- Browser automation must be user-triggered and restricted to adapter-declared capabilities and reviewed destination permissions. Visible mode is the default; users may explicitly enable headless mode in Preferences. When an application requires user input, human verification, or review of truth-sensitive answers, pause and reopen the same queue item in a genuine visible browser. Headless mode is not a way to bypass user action or destination restrictions. Job-feed grants do not confer candidate-form permissions; each application operation requires its own destination-specific capability and evidence.
- The existing Playwright helper is a limited prototype. The proposed nodriver/Chrome worker requires separate security review; no migration is implied by this document.
- Persistent profiles are permitted for the user's convenience and explicit account choice. Never use persistent profiles, residential proxies, sticky IPs, locale/timezone changes, or browser fingerprint changes to disguise automation.
- Users may explicitly route an assisted browser session through their own locally installed and running Tor SOCKS5 service for network-origin privacy. This is not a stealth feature or permission bypass. Maxer connects only to a loopback SOCKS listener, requires explicit opt-in, resolves destination hostnames through Tor, and fails closed without direct-network fallback. Maxer does not install, launch, or reconfigure Tor. The browser's HTTPS host allowlist, destination permission checks, submission payload review, and user-confirmation requirements remain in force; stop when a destination restricts automated activity.
- Use the user's actual browser locale/timezone by default. Other proxy services are not supported for assisted employer sessions.
- Do not use stealth plugins, CAPTCHA solvers, MFA bypass, TLS impersonation, browser-cookie extraction, or cookie transfer to HTTP clients.
- If a site displays CAPTCHA, MFA, bot detection, access denied, 401/403/429, or a restriction warning, stop automated activity and pause the application session. The user may complete a normal verification step in the genuine browser; Maxer must not solve or bypass it.
- Do not widen an application network allowlist merely to work around a blocked resource. Validate every external host and redirect.
- Autofill only confirmed profile information and fields the adapter is permitted to populate. Never overwrite existing data without a clear user action.
- Screening, eligibility, work authorization, demographic, compensation declarations, and legal answers must be user-authored or explicitly selected and reviewed. Never infer an answer.
- A final review must show the employer, role, URL, populated values, chosen documents, missing fields, and warnings. Protect sensitive answers from unintended exposure, but allow the user to inspect what will be submitted.
- Maxer may activate the employer's final Submit control only when the exact employer host has documented, reviewed submit permission and the user separately approves that specific application from a fresh live-form review.
- While submission is armed, release only one request whose body matches the reviewed snapshot and which is a top-level main-frame form navigation; block background requests and nested-frame submissions even when their payload matches.
- The review must show the employer, role, destination URL, populated values, selected documents, missing fields, and warnings. The user must attest that all required values and truth-sensitive answers are accurate.
- Every submit action requires a separate user confirmation. Queue creation, application approval, profile autofill, or a prior submission must never imply consent to submit another application.
- When host permission is missing, expired, unreviewed, or revoked, submission remains manual. Never bypass CAPTCHA, MFA, bot challenges, rate limits, or access controls.
- After an uncertain submission outcome, stop and require the user to verify directly with the employer. Do not retry automatically.

### 4.8 Account and password-manager integration threats

- Do not silently collect credentials from web forms, browser memory, network traffic, or password-manager UI.
- Use only the official local interfaces: KeePassXC Secret Service via `secret-tool`, Bitwarden `bw`, 1Password `op`, and Proton Pass `pass-cli`. Child processes use fixed executable names, argument arrays without a shell, bounded timeouts/output, and a minimal environment allowlist.
- Request only the selected credential for the selected site; do not import an entire external vault unless the user explicitly requests a supported encrypted migration.
- Validate exact HTTPS origin before credential handoff. Handoff is accepted only when the linked item origin, active application target, and visible browser page host match exactly. Never autofill a password into a lookalike domain, redirect, or unrelated page.
- Provider session variables are passed only to the matching CLI process when needed; Maxer never persists provider tokens or master passwords. Provider item links store references and supported HTTPS origins only. Unlinking removes the local reference without signing the user out of the provider.
- Provider disconnect removes Maxer's item references; provider sessions remain managed by the official provider client. Clear temporary credential variables and do not return passwords from handoff APIs. Handoff fills one empty username field and one unique empty password field, does not overwrite populated controls, and never submits the application.
- Do not store password-manager master passwords in Maxer.
- Browser-session profiles are stored separately per destination account. They contain website authentication state and are equivalent to credentials; never export them in plaintext or include them in ordinary workspace exports as raw profile files.
- Do not transmit vault content, website passwords, cookies, or recovery codes to AI providers.

### 4.9 AI provider threats

- AI integration is disabled unless configured.
- Disclose which profile, resume, job, and draft data will be sent before each relevant operation; obtain explicit consent.
- Minimize data and do not include credentials, session tokens, API keys, or unnecessary sensitive fields.
- Treat model output as untrusted. Validate generated claims against confirmed profile facts and require user review.
- Model output must not directly submit forms, change account security, or bypass user confirmation.

### 4.10 User-authored plugin threats

User-authored JavaScript is executable code and must be treated as trusted code. It is not evaluated in the server, worker, or main application origin. Enabled scripts execute in per-plugin sandboxed iframes with an opaque origin, no same-origin access, no popups/forms/top navigation, and a restrictive Content Security Policy that blocks direct fetch-style connections and external resource loads. The sandbox does not prevent navigation of the iframe's own browsing context: plugin code can place data it can read into a navigation URL, causing the destination to receive it. CSP `navigate-to` is not a dependable cross-browser control. The parent only accepts bridge messages from the exact iframe window and opaque origin.

- Plugins start disabled. Installing/importing code never enables it.
- The host exposes only versioned, explicit bridge methods. Every data/action method checks the individual plugin's granted permissions; hidden controls are not authorization.
- Job and application data sent to plugins is reduced to documented allowlisted fields. Notes, resumes, generated documents, contacts, screening answers, credentials, cookies, vault records, and browser-profile contents are excluded.
- Job writes are limited to the existing save/hide disposition endpoint. No general database, filesystem, shell, direct network, application-submission, or server-extension API is exposed. The iframe's own navigation remains an outbound channel; only install code from an author you trust.
- Bound plugin source size, message size, request rate, data result counts, hook execution time, and namespaced storage.
- Revoke capabilities by editing permissions or disable/delete the plugin. Recheck plugin source after every imported update.
- Plugin UI and browser storage remain untrusted; do not use plugins to process secrets or sensitive documents.

Iframe/CSP isolation is defense in depth, not a formal security boundary or a substitute for code review. A malicious plugin may still consume browser resources, exploit a browser vulnerability, mislead the user in its own UI, or exfiltrate plugin-visible data through iframe navigation. Enable only code you wrote or carefully audited and trust. Future plugin capabilities require focused threat-model review and tests.

### 4.11 Dependency and supply-chain threats

- Keep dependencies minimal and lock versions.
- Review maintenance, license, install scripts, and native dependencies.
- Do not download and execute remote scripts during routine runtime.
- Review the Python browser worker and any cryptographic dependency as security-sensitive components.

## 5. Application security requirements

### Input, output, and authorization

- Validate every API input, source payload, account-provider response, and persisted configuration.
- Apply strict limits to strings, arrays, files, pagination, search terms, body size, and browser actions.
- Use parameterized SQL.
- Escape untrusted output and sanitize supported rich text.
- Require owner authentication and server-side authorization for all private data, vault, profile, document, source, browser, and application operations.
- Never trust hidden UI controls as authorization.

### Secrets and configuration

- Keep secrets in the OS secret store or encrypted vault, never source files, test fixtures, screenshots, committed environment files, or ordinary config JSON.
- Example environment files contain placeholders only.
- Do not log environment variables or full configuration objects.
- Encrypt Playwright storage state and Nodriver profile archives with the unlocked vault key and account-specific authenticated data; never store browser state unencrypted in SQLite.
- Require the vault to be unlocked before opening a persistent profile; flush the active profile before explicit/inactivity vault lock; disconnect stops the session and re-encrypts the current profile; deletion requires recent vault authentication.
- Keep profile snapshots account-scoped, capped at 50 MiB, encrypted in vault backups, and securely deleted through the workspace deletion path.
- Keep source board IDs separate from secret API credentials.
- Keep password-manager tokens, browser cookies, and vault recovery data out of ordinary diagnostics.

### Logging and audit

- Log event type, time, outcome, internal ID, and source/adapter identifier as needed.
- Never log passwords, cookies, tokens, recovery codes, full resumes, full application answers, or unnecessary contact details.
- Audit authentication, vault unlock/reveal/export/delete, provider connect/disconnect, browser session start/stop, source-policy changes, user approvals, and application submission outcomes.
- Audit records must not contain secret values or full sensitive form contents.

### Backups and deletion

- Explain exactly which local files are included in a backup.
- Do not silently upload backups.
- Keep vault/browser-profile backups encrypted and separately opt-in.
- Validate restore into a new data directory before replacing an existing workspace.
- Delete database records, documents, vault entries, browser profiles, and derived copies under Maxer's control.
- Explain filesystem snapshot, SSD wear-leveling, and external-service limitations.

## 6. Security acceptance checklist

Before expanded discovery:
- [ ] Custom source fetching blocks SSRF and DNS rebinding.
- [ ] Every source has recorded access method, permission, attribution, retention, and request limits.
- [ ] Challenges and access denials stop further automated access.
- [ ] Malicious posting content cannot execute or alter configuration.

Remaining vault security review:
- [ ] Encryption, KDF, and key recovery are independently reviewed.
- [ ] No plaintext credential or master key is stored or logged.
- [ ] Reveal/export requires recent reauthentication.
- [ ] Auto-lock, clipboard handling, encrypted export, restore, and deletion are tested.
- [ ] Password-manager access is explicit, scoped, and revocable.
- [ ] Lookalike domains and redirects cannot receive stored credentials.

Before persistent browser sessions:
- [ ] Profiles are isolated per destination account and protected at rest.
- [ ] Browser close/crash/lock cleanup is tested.
- [ ] Nodriver's optional IPC worker and browser lifecycle have passed live headed-Chrome acceptance tests and an independent security review.
- [ ] CAPTCHA/MFA/bot/access-denied states pause automation.
- [ ] No stealth, proxy-based disguise, cookie replay, or fingerprint evasion exists.

Before application submission:
- [ ] Adapter permission evidence applies to the exact destination and operation.
- [ ] User authorization is recorded.
- [ ] The opt-in automatic-submit path and manual fallback are tested for each supported destination.
- [ ] Prepare/review mode displays the outgoing application to the user.
- [ ] Automatic submission stays disabled until the user enables the exact-host `submit` capability; each submission requires a fresh review and separate per-application confirmation.
- [ ] Duplicate submissions are prevented across retries and restarts.

## 7. Security review history and known limitations

- Account-scoped Playwright storage snapshots and Nodriver profile archives are encrypted with the local vault key, included in the encrypted vault backup, and flushed before vault lock. This implementation has not received an independent security audit. Profile archives are capped at 50 MiB and use the local `tar` utility for Nodriver profile packaging.
- The application adapter permission registry records evidence URL, notes, and user-reviewed capabilities for opening, blank-field autofill, document attachment, screening assistance, and optional submission. The `submit` capability is omitted from the default capability set; enabling it requires exact-host evidence and user confirmation, and each application still needs a separate fresh-review approval. Employer permission declarations are user-entered and not independently verified.
- The Nodriver worker and IPC are protocol-tested but live headed-browser lifecycle, packaging and AGPL obligations remain unaccepted. Playwright remains the default.

The existing code-level review covered local network exposure, request-origin enforcement, authentication/session handling, API authorization, database location and permissions, source handling, rendering, deletion, dependency auditing, resume validation, backup/restore, and worker recovery. It is not an independent penetration test or formal certification.

Known current limitations:
- The SQLite workspace supports optional SQLCipher encryption at rest using an OS-protected key in the desktop app. Users can enable or disable it from Preferences; disabling retains a verified encrypted recovery copy before re-keying the active database to plaintext. This setting does not encrypt resumes, exports, or every browser-profile file. Use OS full-disk encryption and a private account.
- The native website credential vault is implemented with encrypted local records, separate master/recovery key wrapping, masked UI controls, reauthentication, configurable inactivity lock (five-minute default), and encrypted backup/restore. Read-only CLI integrations for KeePassXC, Bitwarden, 1Password, and Proton Pass are implemented with exact-origin, user-confirmed browser handoff. The native vault, password-manager handoff, and encrypted persistent browser profiles still require independent security review.
- The current browser-assistance prototype uses a driver abstraction with Playwright as the default. An opt-in nodriver Python worker and authenticated, bounded Unix-domain IPC have protocol tests, but live headed-Chrome behavior, license compatibility, WebSocket/download/popup enforcement, worker crash recovery, and independent security review remain acceptance gates. The nodriver option is experimental, Unix-only, and not approved as a production default. Browser assistance supports Greenhouse, Lever, Ashby, Workday, iCIMS, SmartRecruiters, and exact-host employer career pages. Generic employer hosts are constrained to public HTTPS destinations and exact-host navigation; job-board destinations remain manual-only. Application capabilities default from Settings → Preferences for existing and future employer boards that inherit workspace permissions. Each board can override those defaults; later workspace changes update inherited boards only. These are user permissions for Maxer, not employer-issued authorization and do not override destination terms or restrictions. Automatic submission is excluded from the initial defaults but can be enabled globally or per board. Clicking Auto Apply is per-application consent for one-run submission when the exact board grant and all live-form safeguards pass; bulk/preparation sessions retain their separate approval step. Uncertain outcomes are never retried automatically.
- The Chromium browser extension uses revocable, owner-scoped connection tokens stored as SHA-256 hashes with explicit jobs-read/write, confirmed-profile-read, resume-tailoring, and application-tracking permissions. Its API bridge accepts only valid Chromium extension origins on the local Maxer host. Profile output is field-allowlisted; resume files, vault credentials, cookies, passwords, screening answers, and submission controls are never exposed. Autofill is user-triggered, fills only blank recognized fields, and never submits forms. Application tracking only updates Maxer's local record.
- The public-page collector is implemented for bounded, same-host Schema.org JobPosting extraction and user-directed single-posting URL imports. It requires HTTPS, validates every resolved address against private/reserved ranges, checks robots, refuses redirects and access challenges, and applies response-size, request, page, and time limits. Generic career-page boards remain disabled until source-specific capabilities and evidence are reviewed and granted. Once explicitly enabled, they can participate in the opt-in, single-board-at-a-time scheduler. The importer fetches only the pasted posting page plus that host's robots.txt; it does not crawl the employer site. It does not execute career-site JavaScript, call undocumented private endpoints, bypass access controls, or automate applications.
- The audit-event table exists, but comprehensive audit recording is not yet wired for every sensitive operation.
- Requirements in this policy describe planned features; checklists remain unchecked until implementation and tests verify them.

## 8. Security review triggers

Perform a focused threat-model review before:
- Enabling non-loopback or remote access.
- Adding multiple users, hosted storage, or cloud sync.
- Expanding public-page crawling, URL import, or browser-assisted page capture.
- Changing the native credential vault cryptography or adding password-manager integrations.
- Changing encrypted browser-profile storage, restore, lock hooks, or supporting remote browser displays.
- Adding browser automation, autofill, or submission for a new platform.
- Adding a source or adapter that uses credentials or submits applications.\n- Expanding the plugin SDK, adding server-side/plugin-worker execution, or granting new data/write capabilities.

## 9. Reference guidance

- [OWASP Application Security Verification Standard](https://owasp.org/www-project-application-security-verification-standard/)
- [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [Greenhouse Job Board API](https://docs.greenhouse.io/job-board)
- [Lever Postings API](https://github.com/lever/postings-api)
