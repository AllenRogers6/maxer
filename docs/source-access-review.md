# Job-source access and integration review

**Last updated:** 2026-11-11  
**Scope:** Job discovery sources, public-page collection, custom boards, and the distinction between posting access and candidate-application permission. This is an engineering review, not legal advice or a universal grant of permission.

## 1. Source permission model

The code now provides a shared `SourceAdapter` contract and a registry for Greenhouse, Lever, Jobicy, Remote OK, Adzuna, USAJOBS, CareerOneStop, and reviewed public career pages. Adapter metadata declares access type, endpoint host, documentation, default request budget, page limit, and supported capabilities.

Each configured source has a persisted `source_access_policies` record and per-operation rows in `source_access_capabilities`. New and migrated policies start as `unreviewed`; every capability starts denied. Search will not fetch from a source until the policy is `approved` and `jobs.discover`, `jobs.fetch_details`, `jobs.store`, and `jobs.display` have explicit permission bases and HTTPS evidence. Revoking, expiring, restricting, or returning a policy to unreviewed disables all grants.

Review and update policies in **Sources → Access policy** or through the authenticated `GET/PUT /api/sources/{id}/policy` endpoint. The policy stores evidence URLs, terms URLs, attribution, retention, request budgets, page limits, review notes, reviewer time, and capability-level permission basis/evidence. Application-form operations remain separate from the job-feed adapter capabilities.


Maxer may ingest job data through:

- Documented public APIs.
- Licensed or partner APIs and feeds.
- Public RSS, XML, JSON, or other documented job feeds.
- Public, unauthenticated employer/job pages when applicable terms, robots directives, and provider instructions permit the intended crawling, storage, display, and use.
- Employer ATS endpoints documented for public job-board content.

Public visibility does not itself authorize automated collection, retention, republication, or application automation. A robots.txt rule is one input to the decision; it does not override terms that prohibit the intended use. Each connector records the source, exact allowed operations, access/terms evidence, attribution, retention, rate limits, last review date, and status. Unreviewed operations are denied by default.

Posting retrieval permission and candidate-form/application permission are separate. A public job feed or API does not authorize browser form completion or submission.

## 2. Existing job-feed integrations

### Greenhouse

Current adapter:
GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true

Greenhouse's public Job Board API exposes published job-board content for a specific employer board token. This is a read-only posting integration, not a global job search API and not permission to use authenticated candidate, Harvest, or other private APIs. Review the employer's exact board and applicable conditions before expanding use.

Reference: [Greenhouse Job Board API](https://docs.greenhouse.io/job-board).

### Lever

Current adapter:
GET https://api.lever.co/v0/postings/{site}?mode=json

Lever's public Postings API exposes published postings for a company site. It is not a universal cross-employer index and does not provide permission to access candidate/account data or automate the application flow.

References: [Lever Postings API](https://github.com/lever/postings-api), [Lever developer documentation](https://hire.lever.co/developer/documentation).

### Jobicy and Remote OK

Current adapters normalize Jobicy's public jobs API and Remote OK's public JSON feed. Preserve provider name, required attribution, and original posting link. Confirm current use, retention, and link-back conditions before changing storage or display behavior.

### Jooble

Maxer supports Jooble's documented REST job-search API through `POST https://jooble.org/api/{api_key}`. The API requires a country-specific key. The adapter submits keyword and location searches, caps each crawl at six requests, paginates recent results, retains Jooble's original vacancy URL, and only creates the built-in source when `JOOBLE_API_KEY` is configured.

Jooble's free plan documents a 100-request daily limit per country key. Maxer therefore does not run an unbounded query fan-out or treat the employer/ATS integration API as a job-search endpoint.

References: [Jooble REST API documentation](https://help.jooble.org/en/support/solutions/articles/60001448238), [Jooble API connection guide](https://help.jooble.org/en/support/solutions/articles/60000922689-how-to-connect-to-the-jooble-rest-api).

### CareerOneStop

Maxer uses CareerOneStop's documented Jobs V2 API at `/v2/jobsearch/{userId}/{keyword}/{location}/{radius}/{sortColumns}/{sortOrder}/{startRecord}/{pageSize}/{days}`. Requests require the API token in the `Authorization: Bearer` header and a registered user ID. Results retain CareerOneStop's original job URL and are tagged as government only when the employer name clearly identifies a public agency or public institution. Search requests are bounded to a small number of recent-first pages.

References: [CareerOneStop Jobs V2 List Jobs API](https://api.careeronestop.org/api-explorer/home/index/JobSearchV2_GetJobsByKeywordAndOnetCode), [CareerOneStop API Explorer](https://api.careeronestop.org/api-explorer/), [U.S. Department of Labor open-data information](https://cloudfront.careeronestop.org/Developers/WebAPI/web-api.aspx).

Configure `CAREERONESTOP_API_TOKEN` and `CAREERONESTOP_USER_ID` to enable the source. These credentials are separate from USAJOBS credentials.

### Adzuna and USAJOBS

Adzuna is accessed through its documented API using user-supplied local credentials. USAJOBS is accessed through its documented Search API using the required API key and registered email. Keep credentials out of ordinary source configuration JSON and source control. Respect each provider's quotas, attribution, retention, and terms.

References: [Adzuna developer API](https://developer.adzuna.com/), [USAJOBS API](https://developer.usajobs.gov/).

## 3. Restricted and partner-only platforms

Indeed, LinkedIn, ZipRecruiter, and other platforms may prohibit general automated crawling, scraping, bulk extraction, or browser automation. Policies and partner programs differ and can change. Do not infer permission from a login page, public search page, robots.txt alone, or a third-party aggregator listing.

For a restricted platform, Maxer may:
- Use an official job-search or partner integration when its scope and terms permit the intended display, storage, and use.
- Use an authorized affiliate/partner integration only within its retention and display rules.
- Provide manual search/open/import when no permitted ingestion is available.
- Prepare an application for user completion only where the destination's rules permit the relevant assistance.

Do not label aggregator results as native listings from Indeed, LinkedIn, or another provider. Preserve actual source/aggregator attribution.

## 4. Public-page collection requirements

The `public_page` adapter is implemented as a separate source type. New sources start disabled and unreviewed. The operator must record HTTPS terms/permission evidence and explicitly grant `jobs.discover`, `jobs.fetch_details`, `jobs.store`, and `jobs.display`. A successful source preview less than seven days old is required before enabling. Any policy update invalidates that preview.

The collector currently implements the following boundaries:

- Use an identifiable client and a per-source request budget enforced over a rolling 60-second window. The default is 6 requests/minute and 20 pages; approved policy settings may raise these within the hard bounds of 120 requests/minute and 100 pages.
- Restrict collection to the configured HTTPS hostname. Every request resolves DNS again, rejects any non-public address, and pins the HTTPS socket to a validated address to mitigate DNS rebinding.
- Limit each source run to 60 seconds, each request to 12 seconds, each response to 3 MB, and discovered URLs to a bounded queue.
- Respect terms, robots directives, published rate limits, attribution, retention, and removal requests.
- Fetch public job-listing pages and linked public listing details only; do not crawl authenticated profiles, inboxes, account pages, or private application data.
- Prefer structured JobPosting data and documented sitemaps/pagination.
- Require HTTPS on port 443, reject redirects rather than following them, and block loopback, private, link-local, reserved, multicast, documentation, and metadata ranges.
- Apply bounded timeouts, response sizes, page counts, request rates, and discovery depth. Requests are sequential.
- Parse JSON-LD `JobPosting` records first, including employer, title, location, employment type, description, posted/expiry dates, posting URL, and explicit hourly compensation. Discover same-host career/job URLs from the configured page and permitted sitemaps.
- Stop on 401, 403, 429, CAPTCHA, bot challenge, access denied, or explicit restriction. Do not rotate proxies, change browser fingerprints, solve challenges, or retry to evade a denial.
- Retain only data the provider permits Maxer to store and display.
- Keep original posting URL, source name, attribution, retrieval time, and source terms/review record.

A custom board bookmark is still manual-only and is never crawled. A `public_page` source is a separate, opt-in connector; it is not added to search until policy approval, preview, and enablement are complete. The current collector reads server-rendered HTML and structured data; it does not execute page JavaScript or automate application forms.

## 5. Application destination permissions

Each ATS/platform adapter separately documents whether it may:
- Open the application page.
- Run a user-visible browser session.
- Autofill standard profile fields.
- Attach selected documents.
- Interact with screening/eligibility fields.
- Submit automatically after user authorization.
- Require the user to perform final submission manually.

Permission can differ by provider, employer tenant, and action. A Greenhouse or Lever posting API does not grant permission to automate forms hosted by that ATS. Check the exact employer page's terms and instructions. If permission is unclear, mark the destination unverified and use manual completion.

Maxer supports two modes:
1. Authorized automatic submission through a method the destination explicitly permits and the user has authorized.
2. Prepare/review/approval. Maxer fills and validates permitted fields, shows the complete application, and waits for user approval. If the destination requires a human submit action or prohibits automated submission, the user directly submits in the browser.

User disclaimer, low concurrency, or Maxer's own rate limit does not replace destination permission.

## 6. Browser/network boundary

The proposed browser stack is nodriver controlling headed Chrome over CDP, isolated behind a supervised local worker. Persistent browser profiles are allowed for legitimate sign-in convenience when expressly selected and securely protected; they must not be used to disguise automation.

Use the user's normal network, locale, and timezone by default. A proxy may be supported for legitimate user privacy/connectivity needs only where allowed. Do not use residential/sticky/rotating proxies, locale spoofing, stealth/fingerprint changes, TLS impersonation, curl_cffi browser impersonation, or copied cookies to evade site controls or bulk-fetch restricted content.

When a CAPTCHA, MFA, bot challenge, 401/403/429, access-denied response, or explicit prohibition appears, pause automation and require the user to take over through the website's normal allowed flow. Maxer must not solve or circumvent the control.

## 7. Source acceptance record

Before enabling a new adapter, record:

| Field | Required evidence |
|---|---|
| Provider/source | Canonical provider and domain |
| Access type | API, partner feed, public feed, public-page, employer ATS, manual |
| Permission | Terms/API documentation/partner agreement/employer authorization |
| Allowed actions | Discover, fetch details, store, display, autofill, attach, submit |
| Attribution | Required provider/source and outbound link |
| Retention | Permitted storage and deletion conditions |
| Rate limits | Documented quota and Maxer request budget |
| Validation | Fixtures, source health, permission and failure-path tests |
| Review | Date, owner, next review, enabled/blocked status |

Only enable a capability after the exact operation has been reviewed and tested. When terms change or a provider objects, disable the affected capability and follow provider instructions.

### Live adapter verification

Run `npm run verify:live-sources` with `MAXER_LIVE_SOURCE_TESTS=1` and `MAXER_LIVE_SOURCE_BOARDS` set to a semicolon-separated list such as `greenhouse=spacex;lever=netflix;workday=target.wd5.myworkdayjobs.com/targetcareers`. The script fetches only the explicitly selected adapters, reports provider records seen, normalized jobs, rejected rows, and duplicate rows, and does not persist postings. Use the **Live source smoke test** workflow for the same check in GitHub Actions. Configure only the provider credentials needed by the selected source kinds.

The live smoke workflow is manual by design: provider availability and credentials are external inputs, and routine pull-request CI remains deterministic. A board returning zero postings is reported as empty; a provider returning records that all fail normalization is a parse warning and fails the audit.



## Enterprise ATS and access evidence

BambooHR, JazzHR, Rippling, Paylocity, UKG, Oracle Recruiting, SAP SuccessFactors, iCIMS, and NEOGOV sources are tenant-specific. They require a canonical employer career-board URL; the dedicated feed/API adapters are used for BambooHR, Rippling, and Oracle Recruiting, while the other vendors use the existing bounded robots-aware public-page collector and Schema.org extraction. These integrations do not bypass authentication, access denials, rate limits, or robots.txt.

Approvals expire after 90 days by default. A reviewer may set a shorter or longer expiry (maximum two years). Expired approvals block collection until reviewed. Public-page collection stores the robots.txt check time, HTTP result, and SHA-256 evidence fingerprint. A robots observation is technical evidence, not legal permission.

## Distributed queue shard assignment

Set the same `MAXER_QUEUE_SHARD_COUNT` on every Maxer node and a unique zero-based `MAXER_QUEUE_SHARD_INDEX` on each. A stable hash of provider kind plus tenant identifier assigns each employer board to one node, using local crawl leases and independent SQLite databases. Keep the same source configurations and shard count on each node. Changing shard count moves ownership; stop workers during rebalancing. This shards crawl execution, not the job database or search index.


## Browser extension and email alerts

The optional Chromium extension is in `browser-extension/`. Install it with Developer mode / Load unpacked, set the Maxer base URL, and paste a high-entropy `MAXER_EXTERNAL_JOB_IMPORT_TOKEN` configured on the server. The extension only reads the active tab after the user clicks Save, and sends the page URL and structured JobPosting metadata to the token-protected API. It does not auto-submit applications or run in the background.

For authorized job-alert emails, configure your inbound email provider to POST its inbound JSON to `/api/inbound/job-alert` with `Authorization: Bearer $MAXER_EMAIL_IMPORT_TOKEN`. Set `MAXER_EMAIL_IMPORT_ALLOWED_SENDERS` to a comma-separated allowlist of sender addresses. Maxer extracts a small number of direct HTTPS links, then validates each target with its existing DNS pinning, robots.txt, and JobPosting parser. Redirect-only tracking links are skipped rather than followed.


## Posting availability verification

The worker periodically checks source posting pages where public access permits. It checks robots.txt first, validates and pins DNS results to public addresses, refuses redirects and access challenges, and marks a posting closed only on HTTP 404/410 or an expired Schema.org `validThrough` date. A blocked, rate-limited, malformed, or unstructured response remains unknown and is retried later; it is never treated as proof the job closed.


## Live external adapter verification

On November 15, 2026, the public Rippling board endpoint for `https://ats.rippling.com/rippling/jobs` returned current JSON job records. The observed response includes `uuid`, `name`, `url`, and `workLocation.label`; some requisitions appear once per available location. Maxer's Rippling adapter maps those fields and consolidates rows with the same UUID into a single job with combined location labels.

Use the live-source workflow with this verified public board as a smoke-test fixture:

```
rippling=https://ats.rippling.com/rippling/jobs
```

This verifies one real, currently reachable external employer board. It does not imply that all nine enterprise vendors have been live-verified: BambooHR, JazzHR, Paylocity, UKG, Oracle Recruiting, SuccessFactors, iCIMS, and NEOGOV still require employer-specific live URLs and, where applicable, credentials or tenant authorization. The other adapters are unit-tested against representative response shapes and use the bounded public-page collector where no documented public API is available.


The live smoke runner now uses a temporary SQLite database, creates disabled source configurations, and enforces the same job-read access policy before each tenant-specific test. For a source that requires manual approval, the workflow requires an explicit authorization checkbox, a permission basis, and an HTTPS evidence URL; the one-off approval expires after 24 hours. The runner never enables scheduled crawling or persists fetched job postings. The prefilled Rippling fixture is a public endpoint check, not blanket permission for unrelated employer boards.


JazzHR uses its public XML job feed when the employer enables it and returns full descriptions; the feed does not supply posting dates. NEOGOV consumes its official GovernmentJobs RSS feed for the configured agency. Both feeds are fetched only after source-policy approval and robots, request-budget, DNS-pinning, and response checks pass. Feed guidance: <https://apidoc.jazzhrapis.com/custom-apply/> and <https://success.neogov.com/insight-product-updates-112/insight-summer-2025-release-notes-15859>.
