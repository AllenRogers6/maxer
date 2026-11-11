# Maxer

**A local-first job discovery and application assistant.**

Maxer helps find stable, entry-level full-time or part-time work, compare openings against configurable preferences, and keep applications organized. It includes explainable matching, saved jobs, application tracking, and a persistent preparation checklist with an explicit final review before an application can be marked ready. Maxer never submits applications or contacts employers.

> **Project status:** Phase 1 and Phase 2 implementation and CI checks are complete. Phase 3 implementation and CI checks are complete; local headed-browser and employer-specific acceptance checks remain pending.

## Technology stack

| Area | Technology |
|---|---|
| Runtime | Node.js 26 LTS |
| Language | TypeScript 6, strict mode |
| Application | SvelteKit 3 + Svelte 5 |
| Styling | Tailwind CSS 4 |
| Server deployment | `@sveltejs/adapter-node` |
| Database | SQLite + `better-sqlite3` |
| ORM and migrations | Drizzle ORM with reviewed SQL migrations |
| Validation | Zod |
| Package manager | npm |
| Unit/integration testing | Vitest |
| Browser/E2E testing | Playwright |

The web app and worker share one codebase and database. They run as separate processes. No Redis, hosted database, or microservices are required.

## Implemented foundation

- SvelteKit application configuration, strict TypeScript, Tailwind CSS 4, Node 26 engine requirement.
- Local owner setup/login/logout, scrypt password hashing, hashed session tokens, login throttling, absolute and idle session expiry.
- SQLite schema, versioned SQL migrations, WAL mode, foreign keys, restrictive data-directory permissions.
- Nonce-based Content Security Policy and loopback/Host/origin checks.
- Read-only job-feed adapters for Greenhouse, Lever, Jobicy, and Remote OK, with bounded requests, timeouts, redirect restrictions, source attribution, and runtime payload validation. Optional Adzuna and USAJOBS integrations activate when their documented API credentials are configured. Other ATS and job-board providers are not scraped; direct provider searches remain available for manual discovery.
- Persistent per-board source-health history for every fetch attempt, including outcome, duration, returned-posting count, error details, and paginated older events.
- Unified job normalization and cross-source deduplication; source-attributed listings; explainable 100-point ranking using target titles, confirmed resume skills, preferred keywords, education, seniority, compensation, freshness, and location; must-have/excluded keyword, posting-age, employment-type, pay, remote, and radius filters.
- APIs for authentication, source configuration, source enable/disable, on-demand search, manual jobs, preferences, dispositions, application tracking, JSON data export, and password-confirmed permanent deletion.
- Dashboard, source management, search preference editor, data export/deletion controls, and application tracker.
- Authenticated PDF/DOCX resume uploads with signature/container validation, checksum verification, private local storage, download, and deletion.
- Local PDF text extraction with Mozilla PDF.js and bounded DOCX text extraction; extracted fields stay as editable drafts until the owner explicitly confirms a profile.
- Per-job resume tailoring and cover-letter drafts based on confirmed profile facts, explicit review before confirmation, immutable version history, and local TXT, PDF, and DOCX export for confirmed versions.
- A multi-platform application directory recognizes common and specialist ATS/job-board systems, including Greenhouse, Lever, Workday, iCIMS, Oracle/Taleo, SAP SuccessFactors, SmartRecruiters, Ashby, Workable, BambooHR, ADP, UKG, Jobvite, Indeed, LinkedIn, ZipRecruiter, Glassdoor, Handshake, USAJOBS, NEOGOV, JazzHR, Breezy HR, Recruitee, Teamtailor, Pinpoint, Personio, Avature, Phenom, Eightfold, and others. Users can save, enable, disable, and remove custom public career-board links. Unknown platforms remain usable in manual mode.
- User-triggered, visible browser sessions for supported Greenhouse and Lever application pages, using an isolated temporary context and restricted request destinations. Other application platforms open in the user's normal browser only. The current Phase 3 slice also supports user-triggered autofill of blank standard name, email, phone, and location fields from the confirmed profile. Existing values are preserved; screening, legal, eligibility, demographic, compensation, and attachment fields are excluded. Final review and final submission remain user-controlled.
- Direct API contract tests and SQLite-backed integration coverage for authentication, source management, jobs/dispositions, applications, preferences, scheduling, search, export, and deletion.
- Playwright browser coverage for first-run setup, job capture, application updates, JSON export, and permanent deletion.

## Remaining Phase 1 release checks

- Perform a local-machine smoke test of first-run setup, production startup, and worker restart.
- Rehearse the database backup and restore locally before relying on Maxer as the only copy of application notes. CI also runs an isolated restore rehearsal.
- Confirm that each configured employer board permits the intended access and refresh frequency.

## Job-source limits

Greenhouse and Lever expose public postings per employer board/site identifier. Jobicy and Remote OK provide public feeds, while Adzuna and USAJOBS require the user's own API credentials configured locally. These providers expand coverage but are not a complete index of every employer or job board. Custom career-board URLs are saved as manual shortcuts; they are not fetched or crawled. Indeed, LinkedIn, and other restricted platforms open directly with the user's search query and location. Maxer does not scrape them or claim that third-party aggregator results are native listings from those sites. Add new automated sources only through documented, permitted APIs or feeds with source attribution and reviewed access conditions.

## Development setup

Use Node.js 26.13 or later. Install dependencies when npm registry access is available:

```bash
nvm install
nvm use
npm ci
cp .env.example .env
npm run db:migrate
npm run dev
```

The development server binds to `127.0.0.1`. Open Maxer consistently using one loopback address (`http://127.0.0.1:<port>` or `http://localhost:<port>`); state-changing requests accept loopback aliases only when scheme and port match. The database defaults to `~/.local/share/maxer/maxer.sqlite`. Set `MAXER_DATA_DIR` to use another private local directory. Run `npm run worker` in a second terminal to execute persisted scheduled searches.

Run the checks with:

```bash
npm run check
npm run test:twice
npm run test:backup-restore
npm run test:worker-restart
npm run build
npm audit --audit-level=high
npx playwright install chromium
npm run test:e2e
```

The Playwright suite starts the production build on loopback and uses an isolated `PLAYWRIGHT_DATA_DIR`. CI also rehearses a live SQLite backup/restore and starts, stops, and restarts the scheduled worker against an isolated database. For optional AI editing, set `MAXER_OPENAI_API_KEY` in the private server environment (never in client code); optionally set `MAXER_OPENAI_MODEL`. AI-assisted editing is shown only when a key is configured. Each individual operation still requires explicit consent. Without the key, all local document workflows continue to work unchanged. `package-lock.json` is committed and generated with Node.js 26; use `npm ci` to install the exact locked dependency tree.

## Privacy and safety

- Loopback binding and a single local owner account by default.
- Profile and application data remain outside the web root.
- Resume uploads are stored unchanged under the private local data directory with generated filenames and restrictive permissions; no resume file is served from a static path.
- Resume text extraction uses local file bytes only. PDF scripting and document actions are not enabled; external worker fetching is disabled. DOCX XML is read as inert text without entity expansion or HTML rendering. Extracted profile data is not saved until manually reviewed and confirmed.
- Job-specific resumes and cover letters are generated locally from confirmed profile fields and saved job text. Missing job terms are flagged rather than added as unsupported candidate qualifications. TXT, PDF, and DOCX exports are generated locally and are available only for confirmed document versions.
- JSON export excludes password hashes, session tokens, and login-attempt records.
- Permanent deletion removes workspace records and the owner account, clears the session cookie, and attempts SQLite secure-delete, WAL checkpoint, and database compaction; schema migration metadata remains so setup can be repeated.
- No employer passwords are stored.
- No automatic application submission or employer messaging.
- No CAPTCHA, MFA, bot-detection, or access-control bypass.
- Optional OpenAI document editing is disabled unless a server-side API key is configured. Each request requires a separate explicit consent checkbox; Maxer discloses the exact data categories sent, uses the Responses API with storage disabled, records consent metadata locally, and never sends data in the background. Local document generation remains the default.

Database backup and restore procedures are documented in [`docs/backup-restore.md`](docs/backup-restore.md). Source access boundaries and the Greenhouse/Lever documentation review are recorded in [`docs/source-access-review.md`](docs/source-access-review.md).

Read [`SECURITY.md`](SECURITY.md), [`AGENTS.md`](AGENTS.md), and [`spec.md`](spec.md) before making changes.


### Screening question control

For supported visible browser sessions, Maxer can display screening, eligibility, and legal-question prompts with available choices. It does not read existing field values or selected answers. Answer drafts are tab-memory only, require an explicit reviewed confirmation before copying, and are never filled into employer forms or submitted by Maxer. The user must paste answers into the employer page and make the final decisions.


### Final application review

Before finishing an application, use the assisted browser's **Final application review** to verify the employer and role, inspect visible field labels and standard contact-field population status, and confirm selected attachment filenames and sizes. Maxer does not expose screening, eligibility, legal, or custom answer values or selected options; those must be checked on the employer's page. Review is read-only and does not upload or submit anything.


### Manual application submission

Maxer does not provide an application submission button or endpoint and never activates employer form controls programmatically. The final review is read-only. When ready, the user must directly operate the employer's visible final submission control in the assisted browser. Maxer does not trigger or confirm that action.


### Phase 3 local acceptance

Run the local headed Chromium check with `npm run smoke:browser-assistance`, then complete the employer-specific permission reviews and Greenhouse/Lever smoke tests in [docs/phase-3-acceptance.md](docs/phase-3-acceptance.md). Public job-posting API access does not itself grant permission to automate an employer's candidate application form. Do not bypass CAPTCHA, MFA, bot detection, access controls, or site restrictions. Phase 3 should not be called fully accepted on a machine until these local checks are recorded.


## Job discovery feeds

Maxer includes read-only feeds from Greenhouse and Lever employer boards, Jobicy's public job API, and Remote OK's public JSON feed. Feed results retain their provider/source links and are normalized into one local job database before deduplication and candidate matching. Jobicy and Remote OK coverage is partial and should not be treated as a complete index of the US job market.

Adzuna and USAJOBS are optional credentialed integrations. Copy the optional values from `.env.example` into your local `.env` and enter your own API credentials. Adzuna requires `ADZUNA_APP_ID` and `ADZUNA_APP_KEY`; USAJOBS requires `USAJOBS_API_KEY` and `USAJOBS_USER_AGENT_EMAIL`. Maxer registers these sources automatically after credentials are present. Obtain keys through the respective providers and follow their current quotas and terms.

Indeed, LinkedIn, ZipRecruiter, Glassdoor and other restricted platforms are offered as direct external searches, not scraped into Maxer. Indeed's terms prohibit unauthorized automated access and applications; Maxer does not crawl Indeed or claim that another provider's aggregated listings are Indeed-native listings. Custom career-board links remain manual bookmarks unless a documented, permitted feed or API is configured.

Search preferences include a general query, multiple target titles, must-have terms, preferred terms, excluded terms, and maximum posting age. The 100-point match score adds title relevance and skill overlap from the user-confirmed resume profile. Unknown or incomplete provider data is treated conservatively and is not invented.
