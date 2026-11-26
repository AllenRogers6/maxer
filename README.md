# Maxer

**A local-first, unified job-search and application automation workspace.**

Maxer is being built as a central hub to find jobs, search across integrated sources, inspect and open postings, compare matches, prepare job-specific documents, manage job-board accounts, and complete applications through permitted integrations and visible or explicitly headless browser sessions.

Automatic submission is off in the default settings but can be enabled globally or for an individual employer board. Existing and newly added boards inherit Settings → Preferences defaults unless the user saves a board-specific override in the employer permissions editor. Updating workspace defaults changes inherited boards only; overrides remain unchanged. These are user permissions for Maxer, not employer-issued authorization, and do not override destination terms or restrictions. Clicking Auto Apply is the user's consent for that one application to submit automatically when the exact employer grant, live-form validation, required-field checks, and duplicate/rate limits all pass. A separate final approval remains in the bulk/preparation-session workflow. Uncertain outcomes pause for manual verification and are never retried automatically.

> **Current status:** Maxer is an implemented local-first job discovery, matching, document-preparation, and application-management workspace. The current branch includes 25 typed provider adapters, employer discovery from current postings and Web Data Commons, resumable and deduplicated ingestion, source-level funnel metrics, mailbox OAuth, resume and document workflows, an encrypted credential vault, encrypted browser profiles, six ATS browser-assistance workflows, and an opt-in live-source verification tool. Independent-database sharding includes coordinator-managed membership, source placement, health checks, fenced leases, failover reassignment, and federated public-job search. Production use still requires per-provider authorization and configuration; only one public Rippling board has previously been reported as live-verified. Nodriver remains experimental and is not production-approved.

## Progress, goals and achievements

The Progress page provides local XP, 250-XP levels, an expanded personal rank ladder, current and best activity streaks, a 28-day activity heatmap, journey statistics, unlockable achievements, and configurable weekly, monthly, and yearly goals for saved jobs, submitted applications, and tailored documents. Meaningful actions award XP once. First-time career assessments, distinct saved career paths, and newly completed career action-plan steps also contribute to progression; reversing and repeating the same action cannot farm XP.

A rotating challenge board offers three daily and three weekly quests from discovery, preparation, applications, and career planning. Quests track recorded actions, reset on the user's local day or week, and award their displayed XP once per period. A separate five-chapter career campaign follows the job-search funnel from shortlisting through preparation, applications, interviews, and outcomes. Campaign chapters do not expire, each completion pays once, and the offer chapter is optional. Achievements are organized by category and rarity, with larger one-time XP rewards for harder milestones. The dashboard separates discovery, preparation, applications, and outcomes so progress is not measured only by application volume. Each domain also has its own mastery ladder (Getting started, Explorer, Builder, Specialist, Expert), calculated from meaningful recorded actions with a visible bar toward the next tier; mastery levels do not grant duplicate XP.

Users can collect profile titles by unlocking specific achievements and equip those titles independently of their current rank. Cosmetic profile frames unlock at XP milestones; loadout selections are saved locally and validated server-side against earned achievements and XP.

Goal reminders are disabled by default. Users can opt into daily, weekly, or monthly check-ins, choose a local time and time zone, and see in-app alerts while Maxer is open or when they return. Desktop and email delivery continue to respect the notification channels configured in Preferences; the background worker must be running for scheduled check-ins.

Rank cards are generated in the browser and share only the personal title, level, XP, streak, and achievement count. This is not a public leaderboard or a claim about rank among other job seekers.

## Discovery, presets, and notifications

- The Sources page includes a curated employer directory with one-switch Greenhouse/Lever setup for common companies, including Stripe and Cloudflare. Enabling an employer adds its source; each source still requires its own permission review before listings can be fetched.
- In-demand occupation rankings use the U.S. Bureau of Labor Statistics' published 2025–35 projected annual openings and wages, refreshed from the national source; they are separate from local workspace activity.
- Search presets save your job-want preferences and the dashboard filters. Load a preset to restore the saved preferences and search filters.
- National labor-market panels use live-fetched BLS May 2025 OEWS employment estimates and the 2025–2035 occupational projections. Preferences controls their automatic background refresh interval; the statistics change when BLS publishes new releases. Set `MAXER_BLS_CONTACT_EMAIL` in `.env` to an operator contact address; BLS may reject automated clients that do not identify a contact.
- Suggested searches and job postings are derived from recent searches and the roles you save or apply to. Suggestions never change filters automatically.
- Browser/computer notifications are opt-in and appear while Maxer is open in the browser with notification permission granted. Email digests are opt-in and require SMTP settings in `.env`: `MAXER_SMTP_HOST`, `MAXER_SMTP_PORT=465`, `MAXER_SMTP_USER`, `MAXER_SMTP_PASSWORD`, and `MAXER_SMTP_FROM`. SMTP credentials remain in environment variables, not the Maxer database. Email currently supports implicit TLS SMTP on port 465.

## Find My Career

Find My Career uses the verbatim 60-activity O*NET Interest Profiler Short Form, with ten activities per RIASEC area and the documented five-point response scale. Maxer converts responses to the official 0–4 values, sums each area to 0–40, and compares the six-area profile with O*NET occupation-interest profiles using Pearson correlation. Official O*NET fit bands (Best, Great, and Good) remain separate from Maxer’s personalized recommendation score. Users control eight ranking factors—interest similarity, earning potential, projected growth, annual openings, training/education path, workplace values, reactions to real O*NET tasks, and overlap with skills explicitly listed in a confirmed resume profile—by setting each from Ignore to Top priority. Maxer normalizes the selected weights over available data, excludes missing signals, and ranks up to ten occupations per current O*NET 31.0 Job Zone group. The selected occupations are ordered globally by personalized score, so the user's weights control the overall order while the per-zone cap preserves variety. The four groups are Job Zone 1–2, 3, 4, and 5. A negative interest correlation may still appear when other user-selected factors are enabled, but it is clearly labelled as an interest mismatch; negative correlations are excluded when interest is the only active factor. Task preference scores use the user's explicit appealing/not-for-me ratings against occupation task statements, not as a job-satisfaction prediction. Resume overlap compares only confirmed skill labels with O*NET transferable and software skill records; an unlisted skill is not treated as proof that the user lacks it, and the score is not a proficiency verification. The personalized score is an explainable comparison aid, not a hiring or satisfaction probability. The underlying O*NET instrument has published research; Maxer’s surrounding planning experience has not been independently psychometrically validated or endorsed by USDOL/ETA.


O*NET 31.0 also provides [Transferable Skills](https://www.onetcenter.org/dictionary/31.0/csv/transferable_skills.html) ratings and [Software Skills](https://www.onetcenter.org/dictionary/31.0/csv/software_skills.html) occupation associations. Maxer imports both into SQLite. If a confirmed resume profile contains recognized skill labels, those signals can contribute to career rankings when the user gives Resume skill overlap a nonzero weight. Transferable-skill ratings are used as occupation relevance weights; software skills retain O*NET hot-technology and in-demand flags. These comparisons are based on listed labels, not a test of ability or proof of professional proficiency. Task reactions and resume skills remain local to the Maxer workspace.

Career guides combine O*NET occupation descriptions, tasks, and related careers with BLS typical entry education, related work experience, on-the-job training, national median wages, projected employment growth, and average annual openings. The training return estimator asks the user to provide a real program cost and current gross income; it does not invent tuition estimates or promise a salary outcome. Its simplified calculation assumes immediate attainment of the occupation's national median wage and does not include taxes, borrowing costs, time out of work, or employment risk.

Users can save up to 12 occupations to a private comparison workspace and compare assessment fit, median and mean pay, projected growth, annual openings, education, and training requirements side by side. Each career guide also includes a tailored seven-step action plan with an occupation task to try safely, a no-cost starting resource, informational-interview questions, skill evidence suggestions, and full-cost/funding checks. Checklist progress and private notes are stored per account, included in workspace exports, and removed when the user removes that saved career. Users can also react to up to eight official O*NET sample responsibilities as appealing, unsure, or not for them. Reactions are saved with a shortlisted career and compared as personal task preferences, not treated as a skill score or job-satisfaction prediction. Users can search for other occupations with overlapping responsibilities based on the tasks they marked as appealing.

Learning resources include a shared general library plus SOC-group and occupation-specialty recommendations. Resources are classified as courses, official/licensing guidance, practice/projects, communities/mentors, references, or other resources. Free access is prioritized; freemium, paid, and unverified cost states are labelled separately. Users can search by resource title or skill, filter by category and cost, remove default recommendations from a career guide, and save their own links.

Optional AI resource discovery searches the configured local SearXNG instance or a server-configured Tavily or Brave Search API, then asks the AI provider selected in Maxer's Preferences to categorize and rank the returned public results. SearXNG must be enabled and use the loopback endpoint in Preferences. Set `MAXER_TAVILY_API_KEY` and/or `MAXER_BRAVE_SEARCH_API_KEY` in the server environment to enable those providers. The user must consent for each search; only the career title, search query, and public result snippets are sent. Search results are not verified endorsements and are never saved automatically. External search API usage may incur charges or quota limits.

O*NET 31.0 database content is imported by the existing background worker and stored locally in Maxer’s SQLite database; that database content is available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The extended Maxer workflow uses the [O*NET Tools Developer License](https://www.onetcenter.org/license_tools.html), which covers modifying or extending these tools and requires attribution and validation. The 60 activity statements and scale remain verbatim. O*NET® is a trademark of USDOL/ETA; USDOL/ETA has not approved, endorsed, or tested Maxer’s added planning questions or presentation. Source profiles link to [O*NET OnLine](https://www.onetonline.org/). Wage, education, and projected openings data use the [Bureau of Labor Statistics occupational projections](https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm).

## Search quality and employer access

The dashboard includes advanced match-score and description-quality filters, and saved presets retain these controls. Search scoring is versioned and recalculated when the matching model changes. Resume tailoring compares normalized skill terms and phrases; gaps are suggestions only and must never be represented as candidate qualifications without confirmation. Job listings are also screened for fraud indicators such as application or screening fees, fake-check requests, money transfers, premature requests for sensitive identity/banking data, and suspicious application-link domains. Search cards and job details show risk markers and the reasons detected; these are heuristics, not proof that a listing is fraudulent or legitimate, and postings remain visible for user review.

Greenhouse/Lever employer board APIs and documented public/official job feeds can be enabled without a separate permission workflow for each employer. Permission review remains for custom public career-page extraction and other sources requiring authorization. This discovery access does not authorize automated application submission or bypass application-site controls.

## Core product direction

- One in-app search across public feeds, documented APIs, licensed/partner sources, and permitted public job pages.
- Full available job details, source attribution, freshness, match explanations, and original posting/application links.
- Custom employer boards, feeds, curated one-switch employer directory, and source configurations with preview and access-policy review.
- Saved search presets, pattern-based job suggestions, browser notifications, and opt-in email digests.
- Job-specific resume and cover-letter preparation from confirmed profile facts, with an opt-in setting to generate draft resumes automatically for Auto Apply jobs.
- Central account manager with an opt-in encrypted local credential vault and password-manager integrations.
- Persistent, isolated, user-authorized browser profiles and visible application sessions.
- Application queues with pause/resume, duplicate prevention, source-specific limits, and durable status.
- Explicitly approved submission for exact employer hosts with documented submit permission; manual handoff remains the default when any check fails.

## Existing implementation

- SvelteKit + Svelte 5, TypeScript, Tailwind CSS 4, Node.js 26, SQLite, Drizzle, and Zod.
- Local owner setup/login/logout, scrypt password hashing, hashed session tokens, login throttling, session expiration, and loopback/Host/origin protections.
- Versioned SQLite migrations, WAL mode, private local data directory, export/deletion, and persistent worker scheduling.
- Read-only Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Workable, Personio, Breezy, Recruitee, and Teamtailor employer-board feeds, Jobicy and Remote OK public feeds, permission-reviewed Schema.org career-page extraction, and optional Adzuna and USAJOBS documented API integrations.
- A shared typed adapter registry for Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Workable, Personio, Breezy, Recruitee, Teamtailor, Jobicy, Remote OK, Adzuna, USAJOBS, and permission-reviewed public career pages, plus configurable RSS/Atom/JSON feeds. Adapters paginate within bounded request budgets, use query/title expansion and nearby ZIP coverage for aggregators, and retain usable list records when optional detail calls fail. Personio XML feeds must be enabled by the employer; Workable and Personio identifiers are account slugs. Source policies use per-operation grants with workspace-wide job-feed defaults and per-source/feed overrides; protected sources still require their own evidence-backed approval, and custom feeds require explicit permission confirmation.
- Resume PDF/DOCX upload, local extraction, user-confirmed profile fields, tailored resume/cover-letter drafts, version history, and TXT/PDF/DOCX export.
- Chromium browser extension with revocable scoped connections to Maxer: save jobs and career-page batches, sync recent jobs/applications, fill blank job-application fields from the confirmed profile, generate tailored resume drafts, and mark applications as applied without submitting employer forms. See [browser extension setup](browser-extension/README.md).
- Optional pre-account setup for appearance, interface mode, motion, local AI files, job sources, and desktop update preferences. The profile wizard follows local account creation, can be skipped, and can be reopened later from Preferences. Guest mode opens an isolated, read-only sample workspace and never exposes an owner's private data. See [onboarding](docs/first-run-onboarding.md).
- Hardware-aware local AI with CPU/GPU/RAM/storage detection, hardware-based model and runtime recommendations, discovery of existing GGUF files and `llama-server` executables in common folders and PATH, SHA-256 verification, opt-in abliterated search, generation controls, and granular profile/task permissions. Maxer does not download or install model/runtime binaries. See [local AI setup and controls](docs/local-ai.md).
- Multi-platform ATS/job-board recognition, custom public career-board bookmarks, and account metadata CRUD associated with the supported platform catalog. Website usernames/passwords and per-account browser profile state are stored as authenticated ciphertext in the local vault; external password-manager master passwords and provider session tokens are not stored.
- User-triggered browser assistance for six provider-specialized ATSs plus 37 recognition-only or generic/manual adapter IDs. Employer-specific landing-page and field mappings, weighted field evidence, value-free FormModel/FillPlan dry runs, ISO/CLDR country data, extended international phone validation, structured blockers/recovery, and submission statistics are implemented. Six provider-specific exact-request validators are wired into the interception gate and tested against synthetic inputs; no live employer request or response fixture has been verified and direct API submission remains disabled. All automated outcomes require explicit employer-side verification by the user.
- Employer board and ATS-host permission editors expose operation grants, evidence, expiration, and per-employer submission limits; editing an approved record requires fresh confirmation.
- Employer-board permission defaults apply to existing and new boards using inheritance; individual boards can override them in the permissions editor. Exact employer/host matching remains mandatory, destination restrictions still apply, and each submission still needs its own approval.
- Independent Maxer-session and credential-vault inactivity locks can be set from 5 minutes to 2 hours or disabled with Never. Absolute session expiry, logout locking, and vault reauthentication remain in force.
- Auto Apply opens a restricted browser for the six recognized ATSs and direct employer-hosted pages, uses saved resume/profile defaults, and can submit in the same run when configured. Saved login profiles and the preparation checklist are optional. Actual required fields, sensitive questions, verification, and destination restrictions can still pause it.
- Dashboard job selection creates or reuses up to 25 application trackers in one batch and preselects them in a shared preparation queue. Employer forms are never bulk-submitted; each submission retains its own eligibility review and explicit approval.
- A typed browser-driver abstraction, default Playwright implementation, and opt-in supervised nodriver Python worker with authenticated Unix-domain IPC and dependency-free protocol tests.

## Implementation status and remaining acceptance

1. **Discovery and ingestion — implemented.** The system includes employer-board adapters, curated board discovery, Web Data Commons release discovery and resumable shard scanning, permission-reviewed public-page collection, mailbox ingestion, cross-source deduplication, staged page-crawl recovery, and per-source ingestion-funnel reporting. WDC records are historical discovery signals, not live vacancy data.
2. **Profiles and documents — implemented.** Resume PDF/DOCX import and extraction, user-confirmed profile data, requirement coverage, stale-source warnings, job-specific resumes and cover letters, revision history, and TXT/PDF/DOCX export are available. AI edits are consent-gated, fact-checked, and reviewed before acceptance. Selected application exports retain version and file-hash provenance. See [document workflows](docs/resume-and-cover-letter-workflows.md).
3. **Credentials and browser assistance — implemented with live acceptance outstanding.** The local vault encrypts credentials and browser-profile snapshots; password-manager handoff is read-only and user-authorized. The Playwright workflow supports six ATS destinations, durable sessions, review, and permission checks. Nodriver is experimental. Real employer testing, legal review, and independent security review remain required.
4. **Distributed ingestion — implemented, deployment-dependent.** Independent SQLite nodes can advertise approved sources to a coordinator, receive weighted source assignments, acquire fenced distributed leases, rebalance after node health expiry, and federate public source-backed postings. The coordinator is a single point of coordination; automatic coordinator election and shared personal/application data are not provided. See [distributed sharding](docs/distributed-sharding.md).
5. **Live provider verification — tooling implemented; evidence incomplete.** `npm run verify:live-sources` tests only explicitly configured, authorized boards and reports normalization results. The one previously reported live verification is a public Rippling board. Other provider adapters still require their own live board tests, credentials, and permission evidence where applicable. See [live source verification](docs/live-source-verification.md).
6. **Operational setup — deployment-specific.** Production credentials, source approvals, mailbox OAuth registration, WDC import endpoints, backups, node URLs/secrets, and authorized employer boards must be configured by the operator.

## Password manager integrations

Maxer reads credentials from the password manager already installed and authorized on the same computer. It stores only the provider item reference linked to a Maxer account; provider passwords, master passwords, API keys, and session tokens are not copied into Maxer's database.

| Provider | Local interface | Setup |
|---|---|---|
| KeePassXC | FreeDesktop Secret Service via `secret-tool` | Enable **Tools → Settings → Secret Service Integration** in KeePassXC, expose the group containing the login, and ensure `secret-tool` is installed. |
| Bitwarden | Official `bw` CLI | Run `bw login`, then `bw unlock`. Start Maxer in an environment containing the resulting `BW_SESSION` variable. |
| 1Password | Official `op` CLI | Install the 1Password CLI and sign in using the supported CLI/desktop-app authorization flow. |
| Proton Pass | Official `pass-cli` | Install Pass CLI and run `pass-cli login`. |

Provider sessions remain owned by their password-manager applications. Maxer does not sign out or revoke them; unlinking an item only removes Maxer's local reference. Searches are restricted to login entries, return metadata only, and are capped. The user selects one item and links it to a saved Maxer account.

For credential handoff, the user explicitly confirms the action. Maxer requires a visible assisted browser session on the exact HTTPS origin saved with that provider item, currently limited to supported Greenhouse, Lever, Ashby, Workday, iCIMS, and SmartRecruiters application hosts. It fills only an empty, uniquely identified username field and exactly one empty, visible password field. It never fills screening/legal answers, overwrites values, submits the form, or bypasses site controls. Review the page and perform the final action yourself.

Official setup references: [KeePassXC Secret Service](https://keepassxc.org/docs/KeePassXC_UserGuide#_secret_service_integration), [Bitwarden CLI](https://bitwarden.com/help/cli/), [1Password CLI item commands](https://www.1password.dev/cli/reference/management-commands/item), and [Proton Pass CLI](https://protonpass.github.io/pass-cli/).

## Source and automation policy

Maxer may ingest public job data through documented APIs, licensed/partner feeds, public feeds, and public pages where the source's terms, robots directives, and other conditions permit the intended collection and retention. Users may add custom boards or feeds, but custom URLs are not automatically trusted or fetched without SSRF-safe validation and a documented access policy. Configured feed sources begin unreviewed, and Maxer will not fetch or persist their listings until the required capabilities have been explicitly approved with HTTPS evidence. Application-form permissions remain separate from job-feed permissions.

A platform being recognized by Maxer does not mean every feature is supported. Indeed, LinkedIn, ZipRecruiter, and other restricted platforms require an authorized integration or other documented permission for automated access. Otherwise, Maxer provides manual access or import.

Maxer does not bypass CAPTCHA, MFA, bot detection, access controls, paywalls, rate limits, or explicit provider restrictions. Users may opt in to route assisted browser traffic through their own local Tor service for network privacy; the browser host allowlist and submission safeguards remain active, and Tor is not used to evade destination controls. Maxer does not use proxy rotation, stealth/fingerprint concealment, cookie replay, or HTTP impersonation to evade a destination's controls. A disclaimer and Maxer's own rate limits do not replace destination permission. When challenged or blocked, automation pauses and the user takes over only through the site's normal allowed flow.

Auto Apply starts from the job card, selects the confirmed profile's source resume or a confirmed job-tailored version when that preference is enabled, fills permitted confirmed profile fields, attaches selected documents where allowed, and advances through bounded supported form steps. It pauses the same durable queue item only when required information, an unsupported step, or user verification needs attention. Users can opt into headless browser sessions and reuse only previously reviewed encrypted answers. Automatic submission remains a separate employer permission and still requires a fresh per-application review and confirmation.

## Technology

| Area | Technology |
|---|---|
| Runtime | Node.js 26 LTS |
| Application | SvelteKit + Svelte 5 + TypeScript |
| Styling | Tailwind CSS 4 |
| Database | SQLite + Drizzle ORM |
| Validation | Zod |
| Unit/integration tests | Vitest |
| E2E tests | Playwright |
| Optional browser worker | Experimental nodriver + Chrome/CDP sidecar; Playwright remains the default |

### Browser drivers and optional nodriver worker

The application uses a platform-independent browser-driver interface. Playwright remains the default driver, with user-selectable Playwright-managed Chromium, installed Google Chrome, or installed Microsoft Edge channels. Firefox and WebKit are not exposed because the current application workflow depends on Chromium-specific request and submission controls. An optional Python/nodriver driver is available for compatibility testing and is disabled unless `MAXER_BROWSER_DRIVER=nodriver` is explicitly set.

Nodriver 0.50.99 is pinned in `python/requirements-browser.txt`; install it in a dedicated virtual environment and point Maxer at that interpreter:

```bash
python3 -m venv .venv-browser
.venv-browser/bin/python -m pip install -r python/requirements-browser.txt
MAXER_BROWSER_DRIVER=nodriver MAXER_PYTHON="$PWD/.venv-browser/bin/python" npm run dev
```

The worker is started on demand in its own process group. Each run gets a 0700 private directory, a per-account Chrome profile restored from a vault-encrypted snapshot and removed from the temporary directory after it is encrypted again, a 0600 Unix-domain socket, and a random per-process token. Version-1 IPC verifies the same OS user where supported, uses one request per connection, caps messages at 2 MiB, and bounds request/startup times. A parent-process watchdog, capped restart backoff, and process-group termination cover abnormal shutdown. It does not expose a TCP listener or write browser secrets to Maxer's database/logs.

The worker launches a browser using an account-scoped profile (visible by default, with the user's explicit headless preference available); enforces the six-ATS host allowlist with CDP Fetch interception; blocks WebSocket URLs and downloads; bypasses service workers; closes pop-up page targets; and only provides bounded DOM operations required by the assisted-form workflow. Users choose the documents in Maxer's preparation review; Maxer can attach those selected files only when the exact employer record permits `attach_documents`. Final submission is disabled by default and requires an explicit `submit` capability, a fresh review, and separate user confirmation for each application. The worker does not expose general-purpose browser control. The persistent profile is archived in a private directory and encrypted by the unlocked vault before the worker exits. Playwright remains the supported default until Nodriver's headed-browser acceptance tests and legal/security review pass.

**Nodriver is not production-approved.** Upstream currently labels it Alpha and distributes it under AGPL-3.0; it also advertises anti-detection capabilities. Maxer does not invoke its challenge-solving, stealth, fingerprint-changing, cookie-export, or insecure-certificate bypass features. The worker is opt-in and experimental while license obligations, transitive dependencies, runtime behavior, browser lifecycle, and policy parity are reviewed. Do not enable it in a distributed build without that review.

Run the worker protocol tests with `npm run test:browser-worker`. Browser profiles are limited to 50 MiB compressed state per destination account. Workspace exports contain profile ciphertext only; the authenticated vault backup carries the key-wrapped profile ciphertext and must be stored securely. The local server body limit is raised to support encrypted profile backup/restore; the service remains loopback-only.


## Insights, job categories, and user plugins

The Insights page adds local workspace analytics:

- Jobs in the local database, including all-time totals and postings first seen in the last 30 days.
- Applications tracked and applications moved to the applied stage in the last 30 days.
- Daily 30-day charts for new postings and applications submitted.
- Most searched keywords, inferred search categories, the most common job categories, and recommendation engagement and match-score calibration.
- Under-the-radar opportunities ranked using match quality, title rarity, recency, and multi-source evidence.
- Category momentum across consecutive 30-day periods, newly discovered employers with multiple openings, and skill frequency/fit signals from job descriptions across consecutive 90-day periods.
- BLS-based overlooked U.S. occupations with high annual openings outside the 30 fastest-growing roles, highlighting replacement-demand opportunities.

These popularity metrics are private to this local workspace. They are not global Maxer rankings. Job counts describe postings retained in the current database; deleting the workspace clears the related activity.

### Career outlook sources

In Preferences, users choose either U.S. BLS occupation projections or World Bank / ILO labor indicators for the world aggregate or a selected country. BLS projections distinguish fastest percentage growth, largest numeric job gains, and annual openings (including replacement demand); May 2025 OEWS data provides employment and wage estimates. World Bank / ILO indicators add country-comparable unemployment, participation, employment-to-population, and broad sector context. They are not occupation-level forecasts or live vacancy counts. See [Labor-market insights and methodology](docs/labor-market-insights.md).

Sources: [BLS fastest-growing occupations](https://www.bls.gov/emp/tables/fastest-growing-occupations.htm), [BLS occupations with the most job growth](https://www.bls.gov/emp/tables/occupations-most-job-growth.htm), [BLS projection methodology](https://www.bls.gov/emp/documentation/data-overview.htm), and [World Bank Indicators API](https://datahelpdesk.worldbank.org/knowledgebase/articles/889392).

### Categories

Built-in categories are suggested from job titles and descriptions. Users can create, rename, recolor, and delete custom categories, then assign custom labels from the selected job's detail panel. Automatic built-in classifications remain separate and are not overwritten by manual custom labels.

### User plugins

Users can create declarative rule packs or write/import JavaScript plugins from the **Plugins** page. Downloadable `.maxer-plugin` packages include a manifest, JavaScript entry point, and optional static assets; Maxer inspects their source and permission requests before installation. Plugins can register custom pages, add job-card badges, provide display-only score adjustments, react to job/application events, read permission-scoped job and application fields, save/hide jobs through Maxer's existing API, show notifications, and keep plugin-specific JSON settings.

Every code plugin starts disabled. The user reviews its source and grants individual capabilities before enabling it. The runtime uses a sandboxed browser iframe with an opaque origin; plugin code does not execute in the Node.js server or worker and receives no filesystem, credential-vault, browser-profile, screening-answer, resume-document, or application-submission API. The Content Security Policy blocks direct fetch-style network connections and external resource loads. However, the iframe can navigate its own browsing context, which can expose data already available to the plugin in a navigation request. Treat plugin source as trusted code, not as safely untrusted code. Job/application read access is deliberately field-limited. Job-card score changes from JavaScript hooks are presentation-only; the core search ranking and stored score are unchanged.

See [Plugin development and security](docs/plugins.md) for the manifest format, SDK, hooks, permissions, example code, and runtime limits. Enable only code you wrote or carefully reviewed and trust. Browser sandboxing is defense in depth, not a complete network-egress boundary or a guarantee against browser vulnerabilities and resource exhaustion.

## Electron desktop application

Maxer includes an Electron desktop shell while retaining the existing SvelteKit/Node server and SQLite data layer. The desktop window connects to a loopback-only server; it does not expose the application on the LAN. The production desktop package carries a Node.js 26.13+ runtime because Electron's embedded Node version is not the runtime used by the Maxer backend.

Start the desktop development app with:

```bash
nvm use
npm ci
npm run desktop:dev
```

Build a local installer for the current operating system and architecture with:

```bash
npm run desktop:dist
```

On Linux, this builds an AppImage and an Arch pacman package (`.pkg.tar.zst`) in `release-desktop/`. The pacman target is marked beta by electron-builder, so validate it locally before distribution. The AppImage is the portable fallback. Debian `.deb` output is deliberately excluded until a real package maintainer contact is configured.

The build copies the currently active Node.js 26.13+ executable into a generated runtime directory before packaging. Build each target on its native operating system; cross-platform installers require a matching Node runtime for each target. Installers are written to `release-desktop/`.

The Electron renderer has context isolation, Node integration disabled, Chromium sandboxing, and web security enabled. It cannot access Electron or Node APIs directly. Navigation stays inside the Maxer origin; HTTPS links and HTTP loopback links (`localhost`, `127.0.0.1`, and `::1`) open in the operating system browser. Insecure non-loopback HTTP and non-web protocols are rejected. This preserves opening local tools such as Ollama and other localhost-hosted applications without granting them access to Maxer's desktop process.

The desktop shell preserves Maxer's existing data locations: `%LOCALAPPDATA%/Maxer` on Windows, `~/.local/share/maxer` (or `$XDG_DATA_HOME/maxer`) on Linux, and `~/Library/Application Support/Maxer` on macOS. Existing databases and resume files are reused rather than silently creating a second workspace. Back up the workspace before testing the desktop build. The previous browser launcher remains available during the Electron migration.

Run the desktop URL-policy tests with `npm run test:desktop`.

## Downloadable desktop-style releases

The [release workflow](.github/workflows/release.yml) creates self-contained archives for Windows x64, Linux x64, macOS Intel, and Apple Silicon. Each archive includes the matching Node runtime, Playwright Chromium, production build, production dependencies, and database migrations. Linux archives still rely on shared system libraries provided by the host desktop distribution.

To publish a release, create and push a version tag such as `v0.2.0`. GitHub Actions builds the platform archives and attaches them to a GitHub Release. The workflow can also be started manually with a version tag input.

End users download the archive matching their computer, extract it, and launch. The desktop supervisor starts the local web server and scheduled-search worker together, restarts the worker with capped backoff if it stops, and shuts down both processes when the launcher closes:
- Windows: double-click `Start-Maxer.cmd`.
- macOS: double-click `Start-Maxer.command`.
- Linux: run `start-maxer.sh` from the extracted folder.

They do not need to install Node.js or run npm commands. The launcher binds to `127.0.0.1` only and keeps the application local to that computer. The launcher window must remain open while Maxer is in use. User data is stored outside the application bundle in the operating system's normal per-user data directory.

## Development setup

Use Node.js 26.13 or later:

```bash
nvm install
nvm use
npm ci
cp .env.example .env
npm run db:migrate
npm run dev
```

The development server binds to 127.0.0.1. Open Maxer consistently using one loopback address. The database defaults to ~/.local/share/maxer/maxer.sqlite; set MAXER_DATA_DIR to use another private local directory. Run npm run worker in a second terminal for the persistent per-board crawl queue. When enabled in Preferences, it crawls one approved/enabled board at a time, spaces requests, refreshes active boards daily, high-relevance boards hourly, and quiet/failed boards weekly or with bounded backoff.

Run the existing quality checks:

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

Optional AI document editing requires a server-side provider key and separate explicit consent for each operation. Local document preparation remains available without an AI provider.

## Privacy and security

- Single local owner and loopback binding by default.
- Resumes and application documents stay under the private local data directory.
- Profile extraction and document generation run locally; external AI use is opt-in and sends only the evidence fields and editable sections described in the consent prompt. Per-request payload hashes and outcomes are available in Preferences.
- Duplicated source-profile snapshots on tailored documents can be purged after 30, 90, or 365 days. The current profile, document text, and revisions remain; AI editing for a purged snapshot is disabled.
- The existing SQLite workspace is not application-encrypted; use full-disk encryption.
- The native vault encrypts optional usernames and passwords with AES-256-GCM, scrypt-derived master-password wrapping, an independent random recovery key, and recovery-key-encrypted backups. It has not yet received an independent cryptographic/security review. Never store plaintext passwords or tokens.
- External password-manager integrations must use official, user-authorized interfaces. Maxer must not silently capture passwords.
- Browser profiles and sign-in state are sensitive. Isolate them per destination account, protect them at rest, and provide lock/disconnect/deletion controls.
- Never log passwords, cookies, tokens, resumes, or screening answers.
- Never circumvent site security or access restrictions.

See [SECURITY.md](SECURITY.md), [spec.md](spec.md), [AGENTS.md](AGENTS.md), [docs/source-access-review.md](docs/source-access-review.md), and [docs/phase-3-acceptance.md](docs/phase-3-acceptance.md).

## Current feed coverage

The shared adapter registry includes public or documented board/feed integrations for Greenhouse, Lever, Ashby, SmartRecruiters, Workday, Workable, Personio, Breezy, Recruitee, Teamtailor, Jobicy, and Remote OK. Optional API-backed integrations include Adzuna, USAJOBS, CareerOneStop, and Jooble and require the operator's API credentials. Tenant-specific adapters cover BambooHR, JazzHR, Rippling, Paylocity, UKG, Oracle Recruiting, SuccessFactors, iCIMS, and NEOGOV; these require per-tenant source-access review and current permission evidence. A provider adapter being present does not mean every tenant has been live-tested or has permission to be queried.

Workable uses its public careers widget; Personio uses the employer-enabled public XML feed. Users can import a single HTTPS job URL through robots-checked Schema.org JobPosting extraction or register a supported ATS board disabled for review. The employer directory contains roughly 22,000 Greenhouse, Lever, Ashby, Breezy, Recruitee, and Teamtailor identifiers from a dated public snapshot; this is not 22,000 verified active employers or a guarantee of current vacancies. Target, The TJX Companies, CVS Health, Dollar Tree, Michaels, Petco, Kohl's, and Nordstrom use the Workday adapter. Blufox Mobile is a curated Workable retailer board.

Each source displays a 30-day ingestion funnel: records discovered, fetched, parsed, inserted, merged, rejected, and excluded, plus current visible postings. Dedupe checks source requisition IDs and exact posting/apply URLs before using a normalized cross-source fallback key. Public-page collection is limited to approved sources, robots rules, same-host URL scope, request/page/time budgets, and bounded redirects/responses. It does not use private endpoints or bypass access restrictions.

Live provider checks are opt-in and only query explicitly configured, authorized boards. Use `npm run verify:live-sources -- --list` to inspect the adapter catalog and `npm run verify:live-sources` after configuring `MAXER_LIVE_SOURCE_BOARDS`. Only a board that returns and normalizes at least one record is counted as live-verified; an empty response proves reachability but not parsing coverage.

