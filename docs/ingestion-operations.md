# Job ingestion operations

## Web Data Commons refresh

The weekly **Web Data Commons employer discovery** workflow resolves the newest dated release from the official WDC directory, follows its JobPosting subset index, downloads all listed shards, scans provenance URLs, and imports up to 5,000 unverified employer domains in 50-candidate requests below the import endpoint's 2 MiB request limit. The scanner checkpoints progress within each shard (default every 10,000 lines) and resumes from the last durable line offset as well as completed shards when the same release and ordered shard set are supplied again; `--checkpoint-lines` adjusts the interval and `--reset` discards the local checkpoint. It reads the RDF subject URL or named graph as posting provenance and filters shared ATS-host domains rather than mistaking the Schema.org type URL for an employer. Up to 256 shards are accepted per run. Successfully processed releases are cached so unchanged snapshots are skipped; manual dispatch supports a force-refresh option.

Set `MAXER_WDC_IMPORT_URL` and `MAXER_WDC_IMPORT_TOKEN` to enable automatic hosted import. Without those values, the workflow publishes a JSON artifact for Sources-page import. The optional `MAXER_WDC_JOBPOSTING_INDEX_URL` variable pins a release, and `MAXER_WDC_JOBPOSTING_SHARD_URLS` supplies explicit shards.

The current WDC corpus is historical Common Crawl data, not live vacancy data. New published WDC releases are detected automatically, but the publication cycle is controlled by WDC.

Discovered domains remain disabled until reviewed. The worker now verifies unverified WDC domains in bounded batches with HTTPS, public-DNS, same-host, robots.txt, redirect, response-size, and access-challenge checks. A successful check enriches the employer name from structured job data or page metadata, records a same-host canonical careers URL, detects supported ATS links, and counts current vacancies only where a public posting API or structured career listing provides a defensible count. It never enables the source or grants collection permission. The directory also learns employer names and supported board URLs from postings returned by existing active feeds, so its discovery set grows beyond historical WDC snapshots. Both posting and application links are considered, but known shared ATS endpoints and job aggregators are excluded; each employer domain is recorded only once per posting. Newly discovered shared-ATS tenants are represented by distinct source IDs rather than being collapsed into a single shared provider hostname; enabled public ATS tenants enter the same bounded verification queue.


## Employer directory freshness

The worker checks a bounded batch of up to 20 static entries, newly discovered employer pages, enabled public ATS tenants, and enterprise tenants with current owner-approved read permissions every 30 minutes. Database-backed verification leases prevent separate worker processes from probing the same board concurrently. Generic WDC candidates receive a bounded page verification; only known public posting APIs are queried for counts. Tenant-specific enterprise feeds are fetched only when their source policy and all read-capability evidence are current. Successful checks update verification state and vacancy count when available; failures retain diagnostics and do not delete, enable, or disable a board.

## Resumable public-page crawling and duplicate protection

Public career-page crawls persist both sitemap and page-queue progress in the source crawl cursor. The current sitemap/page is checkpointed before its request, and newly discovered URLs and extracted postings are committed together after processing. A worker restart resumes from the unfinished sitemap or page rather than restarting the entire traversal.

CI now includes a real two-process recovery rehearsal: one worker is held at an in-flight public-page request after its page cursor is persisted, the process receives `SIGKILL`, and a second worker must claim the expired lease, resume the page, ingest its posting once, and clear the ready checkpoint. A separate two-process rehearsal proves verification leases prevent duplicate employer-board probes. Fetched postings are staged separately from the page cursor. When a crawl completes, its checkpoint enters a ready-to-ingest phase and remains durable until the normal job-ingestion path has persisted the batch and acknowledges it. If the process stops between crawling and ingestion, the next run replays the staged postings without refetching the pages. Incomplete crawls retain their cursor and are scheduled for a one-minute continuation; ordinary source refresh cadence resumes after the queue is exhausted.

Job deduplication continues to use source identifiers, canonical posting URLs, and normalized employer/title/location keys. A persisted similarity index adds conservative cross-source matching using normalized employer names, token similarity for titles, location agreement, employment type, work arrangement, and description similarity. Same-source postings with distinct requisition IDs are deliberately not merged by near-duplicate matching. This reduces repeat listings across feeds while preserving separately advertised openings. Existing availability checks remain independent and continue to verify public posting URLs on their normal schedule.

## Source ingestion funnel

Per-source health history records separate stages for each completed fetch:

- `jobs_discovered`: raw posting records reported by the provider response or feed.
- `jobs_fetched`: normalized job records returned by the adapter.
- `jobs_parsed`: fetched records that pass Maxer's required-field and shape validation.
- `jobs_inserted`: new canonical postings stored by Maxer (`jobs_stored` in the event schema).
- `jobs_merged`: fetched records linked to an existing canonical posting (`jobs_deduplicated` in the event schema).
- `rejected_jobs`: malformed or invalid records rejected by the adapter or ingestion pipeline.
- `jobs_excluded`: valid postings filtered from matching or display, with exclusion reasons retained separately.

`jobs_returned` remains available for compatibility and mirrors `jobs_discovered`. Historical rows are backfilled conservatively: discovered uses the old returned count, while fetched uses the old parsed count because older events did not persist a separate fetch stage. The Sources page aggregates these event counters over its selected period; currently visible postings are a separate live count.


### Mailbox OAuth authorization

1. Register an OAuth application with the mailbox provider. Enable authorization-code flow with PKCE, offline access/refresh tokens, and the mailbox scope for the selected protocol. For Google, the tool requests `https://mail.google.com/`. For Microsoft, it requests the protocol-specific Outlook IMAP or POP scope plus `offline_access`.
2. Add `http://127.0.0.1:8765/oauth/callback` as the redirect URI and place the app's client ID in `MAXER_EMAIL_IMAP_OAUTH_CLIENT_ID` or `MAXER_EMAIL_POP3_OAUTH_CLIENT_ID` in the ignored `.env` file. Client secrets are optional for public/native clients.
3. Run `npm run authorize:mailbox -- --protocol imap --provider google --email you@example.com` (or `--protocol pop3`, `--provider microsoft`). The tool launches the browser, validates OAuth state, exchanges the authorization code using PKCE, and writes the returned refresh token and mailbox connection settings to `.env` with mode `0600`. It never prints the token.
4. Restart Maxer completely so the server and worker reload the local configuration. Access tokens are refreshed and cached in memory; provider-rotated refresh tokens are atomically persisted to the configured environment file. Do not commit or share `.env`.

The OAuth authorization helper supports Google and Microsoft endpoints. Other OAuth providers can still use the documented environment-based refresh-token configuration, but require their own provider registration and token endpoint.

## Batch source-policy review

`POST /api/sources/policies/bulk` accepts up to 25 individually evidenced source approvals. Every entry needs its own HTTPS evidence URL and permission basis. The request must set `confirmOwnerReview: true`. Batch approval grants only job discovery, detail fetch, storage, and display capabilities supported by the adapter; it never grants application submission or form automation.

Discovery alone is not permission. Review each source's evidence before using the batch endpoint.

## Live adapter verification

Fixture tests exercise adapter parsing without external network access. The explicit live verifier performs a bounded, read-only request only to boards listed by the operator:

```bash
npm run verify:live-sources -- --list
```

Configure `MAXER_LIVE_SOURCE_TESTS=1` and `MAXER_LIVE_SOURCE_BOARDS=kind=identifier;kind=identifier` in `.env`, then run:

```bash
npm run verify:live-sources
```

The run is capped at 50 boards and reports `ok`, `empty`, `parse-warning`, `failed`, missing credentials, and missing authorization separately. `ok` requires at least one normalized posting; an empty response is reachability only. Tenant-specific ATS adapters need current source policy approval or explicit one-hour test authorization backed by HTTPS evidence. New test sources remain disabled. The JSON report can be stored with `MAXER_LIVE_SOURCE_REPORT_PATH`. See [live-source-verification.md](live-source-verification.md).

## JavaScript-rendered job pages and imports

The Chromium extension connects to Maxer with a revocable, scoped token created at `/extension`. It can save the active job, save bounded career-page batches, read recent saved jobs and application activity, read only the confirmed profile fields needed for user-triggered autofill, create tailored resume drafts, and mark a job applied in the local tracker. Each action requires an explicit click. Autofill fills recognized blank fields only; it does not answer screening questions, attach files, or submit forms. Marking applied does not submit an employer application. The crawl remains limited to public HTTPS pages on the original same-origin career site.

The existing authenticated CSV/bookmark importer and allowlisted inbound job-alert webhook remain available. Email forwarding providers can POST parsed email fields or a raw RFC 822/MIME message (`message/rfc822`) to `/api/inbound/job-alert`; Maxer decodes multipart plain-text/HTML bodies, checks the exact sender allowlist, and imports bounded HTTPS links. Direct IMAP/POP mailbox polling is available for providers that expose TLS mailbox access; OAuth2/XOAUTH2 and legacy app-password authentication are supported.

## Direct job-alert mailbox polling

The worker checks configured IMAPS and/or POP3S mailboxes every five minutes. Both transports require verified TLS; plaintext POP3/IMAP and STARTTLS fallback are not used. Credentials are read from the process environment and never stored in the application database. XOAUTH2 can use a short-lived access token directly or refresh an OAuth2 refresh token at a configured HTTPS token endpoint. Messages are fetched without deleting them, sender allowlist validation is shared with the inbound webhook, links are capped and imported through the existing robots/DNS/access-challenge checks, and message UID plus SHA-256 content hash are persisted for deduplication.

Supported process environment variables:
- IMAPS password mode: `MAXER_EMAIL_IMAP_HOST`, `MAXER_EMAIL_IMAP_USER`, `MAXER_EMAIL_IMAP_PASSWORD`; optional `MAXER_EMAIL_IMAP_PORT` (default 993) and `MAXER_EMAIL_IMAP_FOLDER` (default `INBOX`). OAuth mode: `MAXER_EMAIL_IMAP_ACCESS_TOKEN`, or a refresh token and client ID; client secret is optional for native/public PKCE clients. Use the authorization flow below rather than copying refresh tokens by hand.
- POP3S password mode: `MAXER_EMAIL_POP3_HOST`, `MAXER_EMAIL_POP3_USER`, `MAXER_EMAIL_POP3_PASSWORD`; optional `MAXER_EMAIL_POP3_PORT` (default 995). OAuth mode: `MAXER_EMAIL_POP3_ACCESS_TOKEN`, or a refresh token and client ID; client secret is optional for native/public PKCE clients.
- Both transports share `MAXER_EMAIL_IMPORT_ALLOWED_SENDERS`. Messages from other senders are recorded as rejected and are not imported.


## Independent-database sharding

The cluster coordinator manages source assignments and distributed leases for nodes with separate SQLite databases. It does not copy tenant credentials or source permission evidence. Every replica must have the same approved source configured locally. See [distributed-sharding.md](distributed-sharding.md) for node configuration, health/rebalance behavior, federation, and coordinator availability limits.
