# Greenhouse and Lever source access review

**Reviewed:** 2026-11-10  
**Scope:** Maxer's read-only public job-posting requests. This is a technical documentation review, not legal advice or confirmation of permission for a particular employer board.

## Greenhouse

Maxer uses `GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true`.

Greenhouse documents that GET endpoints on the Job Board API expose public job-board data and do not require authentication. The API is described as a way to export public jobs for custom career sites and job boards. Greenhouse's current support overview also says requests may be rate-limited for security and traffic reasons. The reviewed documentation does not publish a universal numeric request rate for the public Job Board endpoint.

Use only a board token taken from the employer's public careers page. Do not use the authenticated Harvest API or attempt application submission.

## Lever

Maxer uses `GET https://api.lever.co/v0/postings/{site}?mode=json`.

Lever distinguishes the publicly accessible Postings API, which exposes a company's published postings and is used to build a custom jobs page, from the authenticated Lever API, which exposes broader account data. Keep the adapter on the public Postings endpoint; do not use authenticated Data API endpoints or request confidential, internal, draft, candidate, or other account data.

Lever's general authenticated API documentation describes a default limit of 10 requests per second per API key, but that is not a published quota for the unauthenticated public Postings endpoint. The same documentation describes HTTP 429 responses and recommends exponential backoff. Do not treat the API-key limit as permission to send public Postings requests at that rate.

## Maxer operating boundary

- Add only a board/site identifier found on that employer's official, publicly accessible careers page.
- Use only the public read-only endpoints above. Do not add credentials, Harvest/Data API access, private/internal boards, or application-submission calls.
- Keep retrieved content local to the user's Maxer instance; this integration is not a redistribution or republication service.
- The scheduler enforces a minimum configured interval of 60 minutes. When every enabled source fails, scheduled searches use a 5-to-60-minute exponential retry backoff; partial failures are recorded and retried on the next configured interval. Manual searches can still be started separately, and there is no per-board cooldown. Avoid repeated manual refreshes and stop refreshing a source that returns HTTP 429 or an access-denied response.
- Exact public-endpoint quotas and terms for every individual employer board were not established by this review. Public API availability is not a blanket license for bulk harvesting or republication. If a board owner or provider objects, disables access, or sets additional conditions, remove/disable that source and follow those conditions.

## Official references

- [Greenhouse Job Board API](https://docs.greenhouse.io/job-board)
- [Greenhouse API overview](https://support.greenhouse.io/hc/en-us/articles/10568627186203-Greenhouse-API-overview)
- [Lever API FAQ](https://hire.lever.co/developer/support)
- [Lever developer documentation](https://hire.lever.co/developer/documentation)


## Separate boundary for candidate application pages

This review covers read-only public job-posting API access only. It does not review or grant permission for Playwright automation on a Greenhouse- or Lever-hosted candidate application. Each employer's application page may have separate terms, instructions, and technical controls. Public API documentation is not blanket authorization for browser automation. Check the applicable employer terms for the exact board before using Maxer's assisted browser; when unclear, obtain permission. Stop on CAPTCHA, MFA, bot detection, access denial, or an explicit restriction. The provider-specific local acceptance procedure is in [phase-3-acceptance.md](phase-3-acceptance.md).

Greenhouse's separate candidate-account agreement for `my.greenhouse.io` includes restrictions on automated means of accessing or using those account services ([Greenhouse User Agreement](https://my.greenhouse.io/users/agreement)). That agreement should not be assumed to describe every employer's public job page, but it reinforces the need to review the terms applicable to the actual workflow. This source-access review does not establish a general permission for candidate-form automation on either provider.


## Multi-platform application destinations

Maxer identifies common ATS and job-board domains for user-facing context. The directory includes Greenhouse, Lever, Workday, iCIMS, Oracle/Taleo, SAP SuccessFactors, SmartRecruiters, Ashby, Workable, BambooHR, ADP, UKG/UltiPro, Jobvite, JazzHR, Breezy HR, Recruitee, Teamtailor, Pinpoint, Rippling, Comeet, Personio, Zoho Recruit, Avature, Phenom, Eightfold, ClearCompany, Dayforce, Paylocity, Paycom, CareerPlug, ApplicantPro, JobScore, Fountain, Workstream, Hireology, Bullhorn, Indeed, LinkedIn, ZipRecruiter, Glassdoor, Monster, CareerBuilder, Handshake, USAJOBS, GovernmentJobs/NEOGOV, SimplyHired, Snagajob, Wellfound, Built In, Dice, FlexJobs, and The Muse. An unrecognized public HTTPS career page can be saved as a custom board.

Platform recognition is informational, not an integration or authorization claim. User-added boards are local bookmarks only: Maxer does not crawl them, fetch their pages, scrape listings, or run scheduled searches against them. Automatic feeds include the reviewed public Greenhouse and Lever endpoints, Jobicy's public API, and Remote OK's public JSON feed. Adzuna and USAJOBS can be activated with user-provided API credentials. Their provider terms, access conditions, quotas, required attribution, and current schemas must be reviewed separately.

For application destinations, any URL must pass public HTTPS validation and is opened manually in the user's normal browser unless it is an eligible direct Greenhouse/Lever page and the user explicitly starts the isolated assisted browser. Indeed and MyGreenhouse candidate portals remain manual-only. No platform is permission to bypass terms, CAPTCHA, MFA, bot checks, or access restrictions, and Maxer never submits an application.


## Additional read-only job feeds

The ingestion layer can normalize Jobicy's public jobs API and Remote OK's public JSON feed. Keep the original provider's attribution and outbound listing URL attached to every result. Jobicy API terms describe use in AI and career tools, subject to attribution and link-back requirements. Remote OK's JSON feed should likewise be attributed and link back to the original post.

Adzuna is queried only through its documented API using the user's own app ID and key. USAJOBS is queried only through its documented public Search API using the user's API key and registered email in the required headers. Credentials are read from local environment variables and never stored in the SQLite workspace. Do not check credentials into source control.

Indeed and other restricted job boards are not crawled. Maxer offers direct search links and can ingest only an authorized provider integration where access, fields, and retention are permitted. Aggregated listings are attributed to the aggregator and must not be mislabeled as Indeed-native results. User-added custom boards remain manual bookmarks unless a documented, permitted feed endpoint is implemented with SSRF-safe fetch controls.
