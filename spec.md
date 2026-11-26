# Maxer — Product and Technical Specification

**Version:** 3.0  
**Last updated:** 2026-11-25  
**Product:** Local-first, unified job discovery and application automation platform  
**Initial deployment:** Single-user local application  
**Initial search region:** Minneapolis–Saint Paul, Minnesota metro; configurable

## 1. Product overview

Maxer is a centralized job-search and application workspace. Users should be able to discover jobs from many sources, search and filter listings inside Maxer, inspect and open original postings, compare opportunities against a confirmed candidate profile, prepare job-specific application materials, manage destination accounts, and complete applications through supported integrations or visible browser sessions.

The goal is to make finding and applying to relevant jobs substantially faster without sacrificing accuracy, user control, privacy, or destination access rules. Maxer is not limited to API-only application workflows: browser automation is a first-class integration method when the actual destination permits the intended interaction.

The initial matching objective remains stable, direct-hire, entry-level full-time or part-time work with reasonable qualification requirements. All preferences are configurable and must never be silently inferred.

### Current implementation status

The branch contains discovery, matching, document preparation/versioning/export, connected accounts, the local encrypted vault and password-manager integrations, a 37-provider ATS adapter registry, six provider-specialized form integrations plus conservative generic form handling, employer-level permission records, durable preparation queues with worker-based resume prewarming, encrypted user-authored screening-answer drafts, final review, explicit per-application submit approval, mutation-aware form scanning, permitted popup/iframe handling, adapter-specific upload preflight, and durable review/confirmation snapshots with mailbox evidence reconciliation. Users choose required attachments and personally review screening/legal answers.

Playwright supports provider-specialized browser form workflows for Greenhouse, Lever, Ashby, Workday, iCIMS, and SmartRecruiters, plus a bounded single-request API capture gate: the exploratory request is blocked, its exact payload is fingerprinted, and separate user attestation is required before an identical request can be released. Provider-specific exact-request validators for these six ATSs are locally tested and wired into Playwright's blocked-before-transmission capture path; they check same-origin HTTPS, provider host/path, POST encoding, and raw-body fingerprints without rewriting the body. This is not an employer-accepted API serializer. Direct API submission remains disabled, none of the six response contracts is live-verified, and all post-click outcomes require explicit employer-side user verification. Other registered ATS entries remain manual-only according to maturity. Unsupported, multi-request, WebSocket, GraphQL, upload, and background transports remain manual-only. Nodriver remains manual-only for submission until it exposes equivalent request-body interception. Playwright remains the default.

Remaining work is explicitly separated from the implemented baseline: broader job-source ingestion; direct per-provider API serializers for unsupported or multi-request transports; live headed-Nodriver/Chrome compatibility and lifecycle acceptance; independent security and AGPL licensing review; and production packaging across supported operating systems.

The discovery interface also includes a curated employer switchboard for common Greenhouse and Lever companies, saved search presets, suggestions based on recent searches and saved/applied roles, and opt-in browser and SMTP email notifications. Email alerts require local SMTP configuration; browser notifications require Maxer to remain open in the browser.

## 2. Product principles

1. **One job-search hub.** Discovery, inspection, matching, preparation, and application tracking should be available inside Maxer wherever the source permits it.
2. **Coverage with provenance.** Show source, retrieval time, freshness, attribution, and original destination. Never imply complete market coverage.
3. **Permission-aware automation.** Support APIs, feeds, public-page collection, and browser workflows only within the destination's documented permissions and access rules.
4. **Explicitly approved submission.** Maxer may activate an employer's final Submit control only when the exact employer host has documented, reviewed submit permission and the user separately approves the current application review. Otherwise, hand off to manual submission.
5. **Human control over truth-sensitive answers.** Never invent profile facts, screening responses, work authorization, eligibility, demographic answers, or legal declarations.
6. **Local-first privacy.** Keep profile, documents, credentials, and browser state local by default. Obtain explicit consent before sending personal data externally.
7. **Secure by design.** Minimize secret exposure, encrypt the credential vault and sensitive session data at rest, isolate browser profiles, and never log secrets.
8. **Honest status.** Distinguish implemented, planned, unsupported, blocked, stale, unknown, prepared, and submitted states.
9. **Efficient architecture.** Prefer focused adapters and shared services over one-off integrations or unnecessary infrastructure.

## 3. Goals

- Search multiple integrated sources from one Maxer search interface.
- Display full available job-posting information inside Maxer, with links to original postings and application destinations.
- Support documented APIs, licensed/partner feeds, public job feeds, and permission-aware public-page collection.
- Let users add custom employer boards, feeds, and supported source configurations, or enable popular employer boards from a curated directory.
- Save and load reusable search presets containing job wants and dashboard filters.
- Recommend searches and postings from recent searches and saved/applied roles.
- Send opt-in browser notifications and email digests for new matches and applications that need attention.
- Normalize, deduplicate, filter, rank, and explain listings.
- Tailor resumes and cover letters using confirmed profile facts.
- Manage destination accounts through user-authorized connections or a local encrypted vault.
- Integrate with established password managers through their official interfaces.
- Run persistent, visible browser sessions for supported platform adapters.
- Process user-selected application queues with pause, resume, retry, and per-platform limits.
- Keep automatic submission disabled in the initial defaults. Let the user enable the `submit` capability in workspace defaults or override it for an individual employer board. Existing and future boards inherit workspace defaults unless overridden; changing defaults updates inherited boards only. The user's one-click Auto Apply action is per-application consent for one-run submission when the exact board grant and all live safeguards pass. Bulk/preparation sessions retain a separate per-application approval. Never retry an uncertain outcome.
- Support a full review-and-approval workflow, with manual submission whenever the effective board permission is disabled or destination restrictions/form checks require it. Workspace defaults and board overrides do not override provider terms, access controls, or explicit restrictions.
- Keep an accurate, privacy-conscious application and session history.
- Make the job search motivating with verified-action achievements, activity streaks, configurable weekly/monthly/yearly goals, opt-in reminders, and private shareable progression cards.
- Support user-authored, permission-scoped plugins that add custom pages, react to application/job lifecycle events, decorate existing UI, and invoke a small set of approved existing app actions.

### 3.1 Find My Career and learning resources

Career assessment results open occupation guides with O*NET duties, skills, tasks, related roles, and BLS education, wage, and outlook context. Each guide combines a general career-learning library with SOC major-group and occupation-specialty recommendations. Resource types are standardized as courses/training, official/licensing guidance, practice/projects, communities/mentors, references, and other. Resource labels retain a more specific description, and access is explicitly marked free, freemium, paid, or unverified. Free resources are prioritized; paid-only recommendations must never be presented as free.

Users can search their guide's resources, filter by type and access cost, hide or restore default recommendations, and save or remove their own HTTPS links. Saved links are scoped to the authenticated owner and occupation. Removing a default recommendation changes only that user's preference; it does not delete the shared catalog entry.

Optional AI resource discovery can query a user-configured local SearXNG instance or a server-configured Tavily or Brave Search API. The AI model configured in Maxer AI Settings classifies and ranks the returned search results into the same resource categories. Search is per-request opt-in: send only the selected occupation title, user query, and public search-result snippets; never include resume, profile, contact, or application data. Keep API keys server-side. Accept only validated HTTPS public result links, retain the title and URL supplied by the search provider, and do not fetch or endorse linked content. The model may categorize and rank existing result IDs but must not create resources or alter their links. Determine cost labels from available search evidence and leave them unverified when evidence is insufficient. Results require user review and an explicit save action; never add them automatically. Clearly disclose that third-party API usage can be limited or billed by its provider.

## 4. Boundaries and prohibited behavior

Maxer must not:

- Bypass CAPTCHA, MFA, bot detection, browser challenges, access controls, login walls, paywalls, robots restrictions, provider rate limits, or explicit site restrictions.
- Use stealth plugins, fingerprint concealment, spoofed locale/timezone, residential proxies, rotating IPs, TLS impersonation, cookie replay, or browser-to-HTTP cookie transfer to evade detection or access restrictions.
- Continue automated requests after a 401, 403, 429, CAPTCHA, access-denied page, or explicit warning. Respect documented Retry-After instructions and stop or pause when access is denied.
- Scrape or retain content where terms, licensing, robots directives, or source-specific conditions do not permit the intended access and use.
- Treat a disclaimer, user acceptance of liability, Maxer rate limits, or low request volume as permission to bypass destination controls.
- Create accounts, accept legal terms, attest to eligibility, answer sensitive screening questions, or make commitments for the user without the required user action.
- Submit an application without required user authorization and destination permission.
- Fabricate or embellish candidate facts, qualifications, work history, compensation, references, availability, or application answers.
- Send resumes, credentials, session cookies, or personal data to an external AI or third-party service without specific, informed consent.
- Use protected characteristics for job ranking.
- Require users to abandon an existing password manager or upload an entire password database to Maxer.

A product disclaimer should explain that users are responsible for verifying application details and complying with destination requirements. It does not replace Maxer's permission checks, security controls, or responsibility to operate within its documented boundaries.

## 5. Candidate profile and search preferences

All search preferences are editable. Initial defaults:

| Setting | Initial default |
|---|---|
| Location | Minneapolis–Saint Paul metro |
| Radius | User-configurable; confirm during onboarding |
| Employment type | Full-time and part-time |
| Employment relationship | Direct-hire employee preferred |
| Seniority | Entry-level, trainee, junior, or no-experience-required |
| Education | High school diploma/GED acceptable |
| Experience | No experience required or limited experience preferred |
| Stability | Ongoing/regular positions preferred |
| Temporary staffing | Excluded by default |
| Contract, gig, seasonal | Excluded by default; user may enable |
| Work arrangement | On-site and hybrid; remote configurable |
| Minimum pay | Unset until the user specifies it |
| Schedule | Any schedule until narrowed |

The confirmed candidate profile may contain name, contact details, general location, resumes, work history, education, skills, certifications, languages, availability, and user-selected application answers. Collect sensitive information only when a specific application requires it. Explain why it is needed and do not use it for ranking.

## 6. Unified job discovery and source ingestion

### 6.1 In-app search experience

Users should enter a search query and combine it with location, radius, job title, company, employment type, work arrangement, salary, experience, education, date posted, keywords, and other supported filters. Results from different providers appear in one normalized list with source attribution and original links.

The job detail view should display all available posting content the source permits Maxer to retain: title, employer, description, location, compensation, employment type, qualifications, benefits, publication/update date, source, first-seen/last-checked time, and application URL. Unknown fields remain explicitly unknown. Users can open the original posting or application page from Maxer.

The search engine fans out to enabled sources independently. A failed source must not discard other results. Show partial-result status, per-source health, freshness, source-specific limits, and the time of the last successful retrieval.

### 6.2 Source categories

Each source adapter implements the shared typed contract and declares its access type, endpoint host, documentation reference, request budget, pagination limit, and maximum supported capabilities. Each configured source has a separately reviewed access policy and an explicit grant for every operation. New and migrated policies default to unreviewed with no grants. Search requires approved discovery, detail retrieval, storage, and display capabilities. Supported access types include:

1. **Official API:** documented search or job-posting API.
2. **Licensed or partner feed:** provider integration with explicit permission.
3. **Public feed:** RSS, XML, JSON, or another documented public job feed with compatible terms.
4. **Permitted public-page collector:** public, unauthenticated job pages where terms and access rules permit the intended crawling, storage, display, and use. Prefer Schema.org JobPosting data, sitemaps, public career pages, and documented pagination.
5. **Employer ATS integration:** documented public job-board endpoints and separately reviewed candidate-application workflows.
6. **Manual/custom source:** user-provided board URL, feed/API configuration, or manually imported posting. Unknown sources remain manual until a reviewed adapter exists.

Public visibility alone is not permission to crawl, store, republish, or automate against a site. Review terms, licenses, robots directives, attribution, retention, rate limits, and technical instructions for each source. A robots allowance does not override terms that prohibit the intended use.

### 6.3 Custom board and source builder

Custom employer boards can be saved as manual links. Custom RSS 2.0, Atom, and JSON Feed URLs can be configured as read-only job sources. The feed editor captures a name, public feed URL, format (or automatic detection), terms/documentation URL, and permission basis. Users must test the connection and inspect a sample preview before saving; the server repeats the test when saving, feeds remain disabled by default, and the latest saved test must succeed before a disabled feed can be enabled for unified searches. Explicit access confirmation is also required.

Feed retrieval accepts public HTTPS hosts only, checks DNS answers for private and non-public IP ranges, rejects redirects, applies a 12-second timeout and 5 MB response limit, validates response content types, and rejects XML document-type/entity declarations. Only recognized job entries with a title are normalized. Feed provenance is retained separately so source filters, deduplication, attribution, and data export continue to work. Curated public career pages can be added through the permission-reviewed public-page adapter, which extracts Schema.org JobPosting data from JSON-LD and HTML microdata on bounded public pages. Pages without usable structured data, and dynamic or otherwise unsupported career portals, remain manual links.

Custom URLs must not enable arbitrary server-side fetching. Apply response-size limits, timeouts, bounded item counts, content-type validation, and strict URL validation. Credentials are not accepted for these public-feed connectors; future authenticated feed support must use the local secret store, not ordinary source configuration JSON. A user-directed single-posting import may fetch one pasted HTTPS URL after public-address and robots checks, but rejects restricted hosts, redirects, access challenges, and pages without usable JobPosting structured data. A pasted ATS URL can register a supported employer feed disabled for review; detection is not permission or activation.

### 6.4 Source behavior and quality

- Preserve canonical source URL, application URL, source identifier, and provider attribution.
- Keep retrieval dates distinct from provider publication dates.
- Store only fields allowed by source retention rules.
- Deduplicate conservatively using source requisition identity and exact posting/apply URLs before source-aware fallback keys; preserve multiple source records for a canonical job.
- Keep a per-source ingestion funnel with returned, parsed, new, merged, excluded, malformed, and visible posting counts, including exclusion reasons.
- Use the persistent worker queue for opt-in per-board scheduled crawls, with leases, inter-board spacing, hot/active/cold tiers, activity-aware refresh intervals, and bounded failure/empty-board backoff.
- Discover supported ATS boards from observed job URLs, but register discoveries disabled so users review and enable them before crawling.
- Expand aggregator searches across a small set of target-title synonyms and nearby ZIP locations, using bounded pagination and provider-side radius filters where documented.
- Cache and use conditional requests where supported.
- Use transparent, identifiable requests and source-specific request budgets.
- Use bounded backoff for permitted transient errors only. Do not retry challenges or access denials to evade controls.
- Honor provider deletion, retention, and attribution requirements.
- Let each provider be disabled independently.

### 6.5 Initial source inventory

Implemented feeds include Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Workable's public careers widget, Personio's employer-enabled XML feed, Breezy, Recruitee, Teamtailor, Jobicy, Remote OK, and user-configured RSS, Atom, and JSON feeds. Adzuna and USAJOBS are optional documented API integrations requiring user-provided keys. Pagination is bounded; SmartRecruiters and Workday use list-first ingestion and fetch only a capped number of details. User-pasted job URLs can import a single structured posting, and discovered ATS boards are registered disabled pending review. Curated retailer pages can be added to the permission-reviewed public-page collector. This is partial coverage, not a complete job-market index.

The platform directory recognizes common ATS and job-board systems including Greenhouse, Lever, Workday, iCIMS, Oracle/Taleo, SAP SuccessFactors, SmartRecruiters, Ashby, Workable, BambooHR, ADP, UKG, Jobvite, Indeed, LinkedIn, ZipRecruiter, Glassdoor, Handshake, USAJOBS, NEOGOV, JazzHR, Breezy HR, Recruitee, Teamtailor, Pinpoint, Personio, Avature, Phenom, Eightfold, and others. Recognition is not an integration or permission claim. Indeed, LinkedIn, ZipRecruiter, and other restricted platforms require a permitted partner integration or other documented authorization; otherwise use manual links/imports.

## 7. Matching and review

- Apply user-selected hard filters before ranking.
- Explain each 0–100 score with a breakdown and scoring version; the deterministic match remains persisted.
- When local semantic vectors are indexed and enabled, blend semantic relevance into job-search ranking as a separate, visible signal without changing qualification evidence.
- Use confirmed resume skills, target titles, keywords, qualifications, compensation, schedule, location, employment type, and freshness when available.
- Unknown values remain unknown and are not proof of poor quality or a confirmed match.
- Never use protected characteristics for filtering or ranking.
- Recalculate scores when the confirmed profile or preferences change.
- Display source freshness and verification status. Never claim a job is open solely because it appeared in an old result.

The current matching profile prioritizes entry-level fit, direct-hire/stable employment, location, qualification fit, schedule, pay, and freshness. Weights remain configurable and must sum to 100.

## 8. Application preparation and automation

### 8.1 Platform-independent application adapters

Build one application engine with individual adapters for ATS/job-board systems. Initial adapter candidates include Greenhouse, Lever, Workday, iCIMS, Oracle/Taleo, SAP SuccessFactors, SmartRecruiters, Ashby, Workable, BambooHR, ADP, UKG, Jobvite, JazzHR, Breezy HR, Recruitee, Teamtailor, Pinpoint, Personio, Avature, and other commonly encountered systems.

Each adapter declares capabilities independently:

- Recognize and open a job/application destination.
- Navigate supported application steps.
- Read visible field labels and validation requirements.
- Populate confirmed standard profile fields.
- Select user-approved documents and attachments.
- Prepare screening-question drafts without inventing answers.
- Validate required fields and identify missing information.
- Present a complete final review.
- Submit through an authorized API or permitted browser workflow.
- Pause for user action or manual completion.

A platform name or public job-feed API does not imply permission for every application operation. Permissions can vary by employer tenant and must be recorded at that level. Job-feed permissions and application-form permissions are distinct records; a feed approval never grants browser assistance, autofill, attachment, screening, or submission rights. Unsupported workflows degrade to manual completion.

### 8.2 Application sessions and queues

Users can start Auto Apply from an individual job card. Maxer creates or resumes one durable application queue item, selects the source resume associated with the confirmed profile or a confirmed job-tailored resume when the preference is enabled, opens the exact employer destination, fills only permitted blank contact fields, attaches selected documents when permitted, and advances through a bounded number of supported form steps. Visible browser mode is the default; users may explicitly select headless mode. When a required field, unsupported step, or human verification requires user action, pause the same item and allow the user to continue after providing the information.

A session queue supports pause, resume, stop, safe transient retries, per-platform concurrency/request limits, maximum applications per session, duplicate checks, and detailed outcomes. Never submit the same application twice because a timeout obscured the prior result. When a challenge, access denial, or unsupported step occurs, pause and show what requires attention.

### 8.3 Explicitly approved submission and manual handoff

Maxer may activate a final Submit control during one-click Auto Apply only after all of the following checks pass: the exact employer host and platform adapter match; workspace defaults and the exact employer-board record both include the distinct `submit` capability; the user invoked Auto Apply for that application; the optional preparation checklist is advisory and never blocks progress; selected documents are confirmed and required attachments are present in the employer page; a live review snapshot matches the current page and identifies exactly one visible, enabled Submit Application control; all actual employer-required fields are present and valid, and any required screening, eligibility, demographic, or legal responses have been answered by the user or remain a manual-review blocker; the platform and session rate/concurrency limits allow the operation; and no previous submission is in progress, recorded, or uncertain. Bulk/preparation sessions require a separate per-application approval.

Before Playwright releases the reviewed request, Maxer validates the exact same-origin HTTPS URL, provider host, provider endpoint pattern, POST method, supported media type, and raw-body fingerprint. For native HTML forms, the snapshot includes successful controls in submission order, hidden fields, repeated choices, submitter values, and selected file bytes. Values are HMAC-fingerprinted with a random key scoped to the active browser session; raw screening answers and file contents are not persisted or logged. Provider-specific capture validators never rewrite request bytes. WebSocket connections are blocked throughout assisted browser sessions; an attempted WebSocket connection while the submission gate is armed also fails the gate. The browser aborts a mismatch before transmission. A confirmed abort is recorded as `manual_required`, not `uncertain`; if the browser cannot confirm whether the request was released or aborted, Maxer records `uncertain` and requires employer-side verification.

The native-form gate supports same-origin POST forms using `multipart/form-data` or `application/x-www-form-urlencoded`. The six specialized ATS adapters also have locally tested provider-specific capture validators, exercised only with synthetic same-origin POST request samples using JSON, multipart, or URL-encoded data. No live employer request fixture or acceptance test has been recorded. These validators are not employer-accepted payload serializers: direct API submission remains disabled, and provider acceptance requires live employer fixtures that are not currently available. Multi-request flows, unknown endpoints, new-window forms, unsupported encodings, and any request whose payload cannot be captured exactly remain manual-submission workflows. Nodriver does not currently expose outgoing request-body interception, so automatic submission is disabled for Nodriver sessions. A successful request locks the browser session against further submission requests, including across redirects; a rejected request can be cleared only by reloading the same application form URL.

The user must personally provide and review all new screening, work-eligibility, demographic, and legal declaration answers. An optional preference may reuse only an encrypted answer the user previously wrote and marked as reviewed for an exact matching question and its choices. Maxer does not infer, generate, or fabricate those answers. The user selects the resume, cover letter, and supporting documents in Maxer's preparation review; Maxer may attach those selected files only when the exact employer/host has an approved `attach_documents` capability. If the destination lacks documented submit permission, the user has not enabled submission, the live form is ambiguous, a required field needs manual review, or an attachment is missing, the workflow hands control to the user for manual submission.

After an explicitly approved click, Maxer never marks the application submitted from response text, route changes, or HTTP status alone. The attempt remains `uncertain` or `possible-success-awaiting-verification`; the queue pauses and the user must check the employer account or receipt email, then explicitly record a manually verified result in durable application history. Uncertain outcomes are never retried automatically.

### 8.4 Preparation, review, and confirmation

The final review shows:

- Employer, job title, application URL, and platform.
- Populated-field status without disclosing values in API responses.
- Screening, eligibility, demographic, and legal answers the user authored or explicitly reviewed, including any previously reviewed answer reused under the explicit preference.
- Attachment fields and any files the employer page currently reports as selected.
- Missing required fields, validation warnings, and unresolved questions.
- Whether automatic submission is disabled or enabled for the exact employer/host, and why a manual handoff is required when it is unavailable.
- The user attestation and confirmation required before any permitted automated submission.

The user can edit the employer form and choose documents. If automatic submission is disabled or any live safeguard fails, Maxer pauses and the user submits directly on the employer website. If enabled, the user's Auto Apply action is the per-application consent to activate one reviewed Submit control in that run. Separate bulk/preparation sessions still require explicit final approval. Automated outcomes require explicit employer-side user verification and are never retried automatically.

### 8.5 Screening questions and legal declarations

Never infer or fabricate screening, work-authorization, sponsorship, eligibility, demographic, background-check, or legal-declaration answers. The user supplies or explicitly selects each answer. Saved answer templates may be offered as drafts, but must be reviewed for the specific application. Legal declarations and attestations require direct user confirmation. Show the user what will be submitted.

### 8.6 Application ledger

Track the job/employer, platform, application URL, documents and versions, application mode, session ID, preparation/review state, user authorization, submission attempt/result, timestamps, errors, and follow-up status. Keep secrets and full sensitive answers out of ordinary logs. Prevent accidental duplicates while allowing an explicit separate application attempt.

## 9. Account manager and credential vault

### 9.1 Connected account manager

Provide a central account manager for job boards and ATS sites. The account manager supports platform-linked metadata and user-managed status; a Connected status is not a verified sign-in. Its optional account identifier and notes are ordinary workspace metadata, not encrypted. The separate vault encrypts an optional username/email and password for each saved account. Tokens, cookies, verified sign-in sessions, and browser profiles are not stored.

Users may choose to store a site's login email/username and password in Maxer's native vault. Passwords are masked by default and require explicit reveal/copy plus recent reauthentication. Do not silently capture credentials from page fields or browser traffic. Prefer the user's chosen password manager as the source of truth when connected.

### 9.2 Native local vault

The native vault is an opt-in, local-only encrypted store. It encrypts each optional username/email and password as one account-bound payload using AES-256-GCM with a fresh 96-bit nonce, 128-bit authentication tag, versioned envelope, and additional authenticated data containing the credential ID. A random 256-bit data key is wrapped separately using scrypt (N=131072, r=8, p=1) for the master password and HKDF-SHA256 for an independent random 256-bit recovery key. Neither the master password nor plaintext data key is persisted. The existing owner-login verifier is not a vault key.

The server keeps the data key in process memory only while unlocked. The vault auto-locks after five minutes of inactivity, and reveal/copy/export/delete require master-password or recovery-key authentication within the previous 60 seconds. Unlock/recovery attempts are rate-limited. Passwords are masked by default; copy attempts to clear the clipboard after 30 seconds where browser permissions allow. Backup archives encrypt vault configuration, linked account metadata, and already encrypted credential records with a key derived from the recovery key. Restore authenticates and validates the archive before insertion. Ordinary JSON exports exclude vault tables and secrets. Independent cryptographic review remains required before production.

Maxer's current SQLite workspace is not application-encrypted. Do not imply the whole database is encrypted. The credential vault and persisted browser profile secrets must be separately protected at rest until whole-database encryption is designed and tested. Full-disk encryption remains recommended.

### 9.3 Password-manager integrations

Read-only integrations for KeePassXC Secret Service (`secret-tool`), Bitwarden CLI (`bw`), 1Password CLI (`op`), and Proton Pass CLI (`pass-cli`) are implemented. The user searches login metadata, selects one item, and links its provider reference and supported HTTPS origin to one Maxer account. Provider passwords and provider session tokens are never persisted by Maxer. Provider authentication remains in the provider's official application/CLI; Maxer does not request provider master passwords or import whole vaults.

Credential handoff requires explicit user confirmation and an active visible Greenhouse/Lever browser session. The linked item origin, supported application target, and current page hostname must match exactly. Maxer fills only a unique empty visible password field and, when unambiguous, an empty username/email field. It does not overwrite values, fill screening/legal fields, submit the form, or bypass MFA/CAPTCHA. The final application action remains with the user. Unlinking removes only Maxer's local item reference; provider logout remains the responsibility of the provider app.

## 10. Browser-session architecture

### 10.1 Browser driver

The browser layer now has a platform-independent `BrowserDriver` contract. Playwright implements the default driver; an opt-in nodriver adapter runs Chrome/Chromium through CDP in a supervised Python sidecar. Application workflows depend on the shared locator/page/session interfaces, not a specific driver.

The nodriver worker is experimental and disabled by default. Each run uses a 0700 private directory and disposable Chrome profile, which is removed after session stop. Its version-1 IPC uses a 0600 Unix-domain socket, a random per-process authentication token, same-user peer checks where supported, bounded newline-delimited JSON messages, request timeouts, a parent-process watchdog, capped restart attempts, and process-group termination. The worker provides only the browser operations required by the current assisted-form flow. It enforces the current host allowlist with CDP Fetch interception, blocks WebSocket URLs and downloads, bypasses service workers, and closes new page targets. It does not expose outgoing request bodies to Maxer; automatic submission is disabled in Nodriver sessions. It does not expose a TCP listener or accept arbitrary browser JavaScript from API clients.

Nodriver's current release is marked Alpha and licensed AGPL-3.0; the upstream project also advertises anti-detection behavior. Maxer does not call its challenge-solving, stealth, fingerprint-altering, cookie-replay, or certificate-warning bypass APIs. Keep nodriver disabled unless explicitly enabled for local compatibility testing. Do not make it the production default until license obligations, upstream behavior, live headed-Chrome compatibility, security boundaries, and packaging are reviewed. Playwright remains the supported default.

Persistent profiles and PDF/DOCX file attachment are implemented for the current driver contracts. Nodriver remains experimental: it requires live headed-Linux Chrome lifecycle testing, profile persistence/cancellation/crash-cleanup tests, IPC/network restriction acceptance, cross-platform packaging, and legal/security review. The Nodriver worker currently requires Unix-domain sockets and the local tar utility; Playwright remains the default. General-purpose browser control is intentionally unsupported.

### 10.2 Visible and persistent sessions

Run Chrome headed. On a local desktop, show the actual browser window. On a remote Linux host, Xvfb may provide a headed display, but it is not itself a user-visible interface; provide a secure interactive viewer/control path whenever the user must inspect, authenticate, answer, or approve something.

Each connected destination account may have one separate persistent browser profile. Playwright storage state and Nodriver Chrome profile archives are encrypted using the local vault key and account-specific authenticated data; the vault must be unlocked before opening a profile. The application stops the active browser and re-encrypts its profile before vault lock. Disconnect saves the encrypted profile; delete requires recent vault authentication. Profiles are exported only in the encrypted vault backup, capped at 50 MiB, and are never shared across accounts. The user selects and sees the account used for each browser session.

### 10.3 Network and browser configuration

Use the user's normal network connection by default. Optional proxy configuration may be supported for a legitimate privacy, enterprise-network, or connectivity requirement where the destination permits it. Never use residential proxies, sticky/rotating IP selection, altered timezone/locale, user-agent/TLS impersonation, or fingerprint changes to disguise automation or bypass destination controls. Browser locale and timezone should reflect the user's actual preferences/device configuration.

Use ordinary HTTP clients for documented APIs and permitted public feeds. Do not copy browser cookies and user-agent values into curl_cffi or another impersonating client for bulk requests or restricted-source access.

If the destination presents CAPTCHA, MFA, bot detection, access denial, a rate-limit response, or an explicit restriction, stop automated activity. The user may complete an allowed verification step themselves in the genuine browser session; Maxer must not solve, conceal, relay, or work around the challenge. Resume only after the destination permits the workflow and the user explicitly resumes it.

## 11. Privacy, consent, and retention

- Personal profile, resume, application, vault, and browser profile data remain local by default.
- No automatic cloud synchronization or credential upload.
- External AI is disabled until configured and separately consented to for each relevant data category.
- Disclose data sent to an external API or password manager and why it is needed.
- Keep source data only for the period and uses allowed by the provider.
- Provide a 30/90/365-day purge control for duplicated source-profile snapshots stored with tailored documents; preserve document text/revisions and disable AI editing for purged snapshots.
- Record application-selected document exports with the exact document version, file format, SHA-256 hash, byte length, and export timestamp.
- Exports exclude authentication hashes, sessions, access tokens, and secrets unless the user explicitly requests a separate encrypted vault export.
- Backups containing credentials or browser data must be encrypted and opt-in.
- Permanent deletion removes application-owned records, stored documents, credential records, and browser profiles under Maxer's control, while explaining limits such as filesystem snapshots and external providers.

## 12. Functional requirements

### 12.1 Accounts and preferences
- **FR-001:** Maintain a local owner account and authenticated private workspace.
- **FR-002:** Support editable profile and search preferences.
- **FR-003:** Keep local data outside the web root with restrictive permissions.
- **FR-004:** Provide export, backup, restore, lock, and permanent deletion controls.

### 12.2 Discovery and source adapters
- **FR-010:** Search all enabled sources through one interface.
- **FR-011:** Support documented APIs, licensed/partner feeds, public feeds, and permitted public-page collection.
- **FR-012:** Let users add custom boards, feeds, and source configurations.
- **FR-013:** Preserve source attribution, canonical URL, application URL, and retrieval timestamps.
- **FR-014:** Normalize and deduplicate without unsafe merging.
- **FR-015:** Show source health, quotas, last success, failures, and partial-result state.
- **FR-016:** Enforce SSRF protection, bounded requests, provider-specific limits, and retention requirements.
- **FR-017:** Stop on access denial, challenge, disallowed terms, or explicit provider restriction.

### 12.3 Matching
- **FR-020:** Apply user-selected filters before explainable ranking.
- **FR-021:** Store score breakdown and scoring version.
- **FR-022:** Treat unknown information conservatively.
- **FR-023:** Never use protected characteristics for ranking.

### 12.4 Documents
- **FR-030:** Import and validate PDF/DOCX resumes in private local storage.
- **FR-031:** Extract candidate information into a reviewable draft.
- **FR-032:** Save profile facts only after user confirmation.
- **FR-033:** Generate job-specific resume and cover-letter versions from confirmed facts.
- **FR-034:** Export reviewed documents to PDF and DOCX.

### 12.5 Accounts and vault
- **FR-040:** Show connected job-board/ATS accounts and their login identifiers/status.
- **FR-041:** Support an opt-in encrypted local vault for email, username, password, and user-approved account metadata.
- **FR-042:** Mask secrets by default and require recent authentication for reveal/export.
- **FR-043:** Support KeePassXC, Bitwarden, 1Password, and Proton Pass through official interfaces.
- **FR-044:** Isolate account credentials and browser profiles by destination and user.
- **FR-045:** Provide vault lock, unlock, recovery, export, and permanent deletion workflows.

### 12.6 Application automation
- **FR-050:** Support per-platform and per-employer application adapters with declared capabilities and permissions.
- **FR-051:** Support user-selected multi-job application sessions and persisted queues.
- **FR-052:** Support pause, resume, stop, failure recovery, per-platform concurrency limits, quotas, and duplicate protection.
- **FR-053:** Prepare job-specific documents and autofill confirmed profile facts where permitted.
- **FR-054:** Keep screening and legal answers user-authored or explicitly user-selected and reviewed.
- **FR-055:** Keep automatic submission disabled by default; allow it only after explicit user opt-in for the exact employer/host, reviewed destination permission evidence, a fresh live-form review, and separate per-application confirmation.
- **FR-056:** Provide preparation/review queues, let users select documents, attach them only where the exact employer capability allows, and keep submission manual whenever automatic submission is not explicitly enabled and approved.
- **FR-057:** Show a complete final review, including missing fields, answers, and attachment status.
- **FR-058:** Record the user's explicit post-submission confirmation as user-reported status without claiming independent verification.

### 12.7 Browser sessions
- **FR-060:** Provide a supervised nodriver/Chrome worker behind a typed local interface, subject to compatibility/security acceptance.
- **FR-061:** Run headed sessions and provide a secure visible control surface for user interaction.
- **FR-062:** Support explicit, isolated, persistent profiles per destination account.
- **FR-063:** Support credential-manager handoff without exposing credentials in logs or page telemetry.
- **FR-064:** Stop on CAPTCHA, MFA, bot challenges, rate limits, access denial, or site restrictions.
- **FR-065:** Never implement stealth, fingerprint concealment, cookie replay, or access-control bypass.

## 13. Architecture and technology

### 13.1 Core stack

| Layer | Decision |
|---|---|
| Runtime | Node.js 26 LTS |
| Application | TypeScript, SvelteKit, Svelte 5 |
| Styling | Tailwind CSS 4 |
| Server | @sveltejs/adapter-node |
| Database | SQLite + better-sqlite3 |
| ORM/migrations | Drizzle ORM and reviewed SQL migrations |
| Validation | Zod |
| Package manager | npm |
| Unit/integration tests | Vitest |
| E2E | Playwright |
| Browser automation target | Playwright by default; optional experimental nodriver + Chrome/CDP Python worker pending live compatibility and security acceptance |
| Persistent work | Separate Node worker and SQLite task records |

The existing implementation uses Playwright for E2E and the current assisted-browser prototype. Playwright E2E tests do not imply the production application driver must be Playwright.

### 13.2 Application modules

Use one modular application, not premature microservices:
- Search orchestration and typed source-adapter registry.
- Public-page collection service with strict SSRF and source-policy enforcement.
- Job normalization, deduplication, filters, matching, and provenance.
- Application adapter registry and session queue.
- Candidate profile, resume, document generation, and version history.
- Account manager, vault service, password-provider adapters, and browser-profile manager.
- Supervised browser worker with a narrow local IPC contract.
- SQLite repositories and separate durable worker process.

### 13.3 Runtime and data directory

Bind to loopback by default. Keep database, resumes, encrypted vault, browser profiles, and session data under a private data directory outside the repository and web root. Use owner-only permissions. Never run concurrent workers against the same leased task or allow two processes to write to one browser profile.

## 14. Core data model additions

Retain existing Profile, JobPreferences, SourceConfiguration, JobPosting, JobSourceRecord, JobMatch, JobDisposition, Application, ApplicationStatusEvent, ApplicationDocument, ScheduledTask, SearchRun, and AuditEvent entities.

Add or extend:
- **SourceAccessPolicy:** source type, host/domain scope, access/terms evidence, approved capabilities, attribution, rate limits, retention, review date, and status.
- **CustomSourceConfiguration:** validated public feed/API/career-page settings and a secret-provider reference; never store secret values in ordinary JSON.
- **ExternalAccount:** platform, login identifier, credential-provider reference, connection state, associated browser profile, and timestamps.
- **VaultConfig / VaultCredential:** singleton key wrappers and per-account versioned AES-256-GCM ciphertext; master-password scrypt parameters and salts; recovery-key wrapper; no plaintext password or username columns.
- **BrowserProfile:** owner/account reference, directory reference, encrypted-at-rest state, driver version, lock state, and last-used time.
- **ApplicationAdapter:** platform/tenant, version, supported capabilities, permission evidence/status, and tested destinations.
- **ApplicationSession:** owner, selected applications, queue state, mode, limits, pause reason, and timestamps.
- **ProgressEvent / ProgressAchievement / ProgressGoal:** idempotent activity XP, unlocked milestone records, and period-based targets; reminder cadence and time-zone preferences stay local and opt-in.
- **ApplicationSessionItem:** application, adapter, step state, user approval, submission result, retry count, and error category.

Schema and encryption details require review before migration. Do not persist raw browser cookies or credentials in ordinary application tables.

## 15. Initial API and UI surface

Routes may evolve, but equivalent operations must be behind authenticated owner authorization.

| Area | Example operations |
|---|---|
| Search | Create/search runs, progress, results, filters, source health |
| Sources | List/add/test/edit/disable custom sources, review policy evidence, manage per-operation grants, request budgets, retention, and attribution |
| Jobs | List, details, open source/apply page, save, dismiss, recheck |
| Documents | Upload, parse, confirm profile, generate versions, export/delete |
| Accounts | List/add/edit/connect/disconnect/delete account records |
| Vault | Initialize, unlock/recover/lock, change master password, create/update/reveal/copy/delete records, encrypted backup/restore |
| Password providers | Connect provider, choose credential, revoke access |
| Browser sessions | Start, attach/view, pause, resume, stop, clean up |
| Applications | Prepare, review, user-controlled manual submission tracking, and application history |
| Progress | Read progression, update goals/reminders, unlock achievements, share a personal rank card |\n| System | Health, worker status, audit history, backup, deletion |

Primary navigation should include Dashboard, Find Jobs, Saved Jobs, Applications, Application Sessions, Accounts, Documents, Profile, Search Preferences, Sources, and Settings/Security. Add a Progress destination for XP, levels, streaks, achievements, editable weekly/monthly/yearly goals, optional reminders, and local rank-card sharing.

## 16. Reliability and quality requirements

- One failing source or adapter must not fail unrelated work.
- Network requests are bounded by time, size, concurrency, and source-specific limits.
- Application sessions survive restarts without duplicate submissions.
- Browser processes and profiles are locked, supervised, and cleaned up on shutdown.
- A session pauses rather than retries when a human verification or access restriction occurs.
- UI distinguishes prepared, awaiting approval, user action required, submitted, failed, blocked, stale, and unknown.
- Test source permissions, SSRF protections, vault encryption/recovery, profile isolation, password-manager revocation, browser lifecycle, challenge-stop behavior, final review, and user-confirmed manual submission tracking.
- Do not mark an employer integration accepted until its exact workflow and permission review pass.

## 17. Implementation roadmap

### Progress and motivation — implemented baseline
- Local XP events are idempotent and tied to verified save/application/document actions; milestones unlock achievements and personal rank levels.
- Users can configure weekly, monthly, and yearly goals for applications, saved jobs, and tailored documents. Optional daily/weekly/monthly reminders run through the existing worker and notification channels.
- Rank cards are generated locally and share only the user's chosen progression summary; no global ranking or private application details are published.

### Existing foundation — implemented baseline
- Local owner authentication, preferences, source registry, search, normalization, matching, source history, application tracking, data export/deletion.
- Greenhouse, Lever, Jobicy, Remote OK, and optional Adzuna/USAJOBS ingestion.
- Resume parsing, confirmed profile extraction, tailored resume/cover letters, version history, PDF/DOCX export, preparation checklist.
- Initial visible Playwright browser assistance for supported Greenhouse/Lever pages, with constrained autofill and manual final submission.

### Next Phase A — unified discovery expansion
- Extend the typed source-adapter and source-access policy registries as providers are reviewed; keep all unapproved operations denied.
- Expand public API/feed coverage and implement permission-reviewed public-page collection.
- Add custom feed/API/board configuration, test/preview, indexing, deduplication, source attribution, and in-app search.
- Add per-source limits, retention, errors, and review controls.
- Keep restricted platforms manual or partner-authorized.

### Next Phase B — account manager and local vault
- Account manager UI and records (implemented).
- Initial local AES-256-GCM vault with a random data key, scrypt master-password wrapping, independent recovery-key wrapping, encrypted username/password payloads, masked credentials, reauthenticated reveal/copy/delete, five-minute auto-lock, and authenticated encrypted backup/restore (implemented; independent security review remains required).
- Read-only KeePassXC, Bitwarden, 1Password, and Proton Pass CLI providers; account/item linking; exact-origin, user-confirmed active-browser handoff (implemented; independent security review remains required).
- Recovery-key-encrypted backup export and authenticated restore (implemented).
- Read-only KeePassXC, Bitwarden, 1Password, and Proton Pass CLI integrations with explicit exact-origin credential handoff (implemented).
- Persistent, isolated browser profiles tied to an account, protected at rest.

### Next Phase C — application automation engine
- Platform-independent browser/app adapter contract and employer-specific permission/capability registry (implemented for Greenhouse and Lever).
- Account-scoped encrypted browser profiles, with vault-lock flush, disconnect, deletion and encrypted backup/restore (implemented; independent review required).
- Confirmed profile autofill, PDF/DOCX attachment, user-authored encrypted answer drafts, required-field checks, and final review workflow (implemented for supported pages).
- Durable multi-application sessions with queue claim, pause/resume/stop, single-browser concurrency, quotas, duplicate prevention, and audit history (implemented).
- Prepare/review queues and explicit user-confirmed manual submission tracking (implemented; destination-specific live acceptance remains required).
- Complete headed Nodriver/Chrome compatibility, crash/lifecycle, packaging, licensing, and security acceptance before production use.

Do not describe permission declarations as independent legal verification or automatically enable capabilities not explicitly recorded for the exact employer.

## 18. Definition of done for the expanded product

- Users can search integrated sources inside Maxer and inspect full permitted posting details.
- Users can add/test custom feeds or boards without SSRF or arbitrary-fetch vulnerabilities.
- Every listing retains source provenance, freshness, and application destination.
- Users can connect accounts and choose native vault or supported password-manager credentials.
- All locally stored vault secrets are encrypted at rest and never appear in logs or plaintext exports.
- Users can run visible, isolated application sessions against tested platform adapters.
- The final employer Submit control is never activated by Maxer; the user controls every submission.
- User-authored legal/screening answers and final reviews are preserved.
- Restrictions, CAPTCHA, MFA, bot detection, rate limits, and access denials stop automation without circumvention.
- Application outcomes are durable, auditable, and protected against duplicate submission.
- Unit, integration, security, and local employer acceptance checks pass.

## 19. Open decisions

1. Nodriver licensing/redistribution review, live browser acceptance, user-operated attachment selection, cross-platform worker packaging, and production security review.
2. Independent review of the implemented vault cryptography, scrypt parameters, recovery-key lifecycle, authenticated backup format, and memory/clipboard handling.
3. Which providers permit public-page crawling, storage, and display of their data.
4. Provider-specific automated application permissions for each employer/tenant.
5. Initial custom source builder scope: feeds/API first, public-page collection after SSRF and policy review.
6. Whether encrypted browser profiles are unlocked through the vault master key or OS keyring.
7. Whether optional encrypted sync is justified; none is enabled by default.

Resolve decisions when their features are implemented. Do not guess about destination permission or security-sensitive cryptography.

## 20. References

- [Greenhouse Job Board API](https://docs.greenhouse.io/job-board)
- [Lever Postings API](https://github.com/lever/postings-api)
- [USAJOBS Search API](https://developer.usajobs.gov/)
- [Adzuna API](https://developer.adzuna.com/)
- [Schema.org JobPosting](https://schema.org/JobPosting)
- [OWASP Application Security Verification Standard](https://owasp.org/www-project-application-security-verification-standard/)
- [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
- [nodriver project](https://github.com/ultrafunkamsterdam/nodriver)


## Search and resume quality updates

- Search filters support a minimum match score and requiring a substantive job description, in addition to keyword, location, employment type, work arrangement, source, posting age, sorting, and page-size controls. Saved presets preserve these advanced filters.
- Employer ATS board APIs (Greenhouse and Lever) and documented public/official job APIs/feeds do not require per-employer permission review to enable ordinary job discovery. Permission review remains for custom public career-page extraction and other externally configured sources where authorization or terms must be verified. This job-discovery exemption does not grant browser automation, document upload, screening, or application submission rights.
- Resume tailoring uses normalized skill-token overlap as well as exact phrase matches. Suggested resume terms are gaps to review, never qualifications to copy into a resume without confirming they are true.
- Match scoring version is advanced so stored scores are recalculated using the current scoring logic.


Browser assistance is modularized around a session controller and injected service runtimes. The controller owns leases, process lifecycle, recovery, navigation, pause/resume, and service wiring. Profile interpretation, page/security classification, widgets, screening/question workflows, FormModel and FillPlan, profile autofill, document attachment, form progression, Greenhouse schema discovery, final review, submission capture/assessment, and credential handoff are separate modules. These services receive narrow session/runtime interfaces rather than owning global browser state.
