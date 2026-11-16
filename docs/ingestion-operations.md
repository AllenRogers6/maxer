# Job ingestion operations

## Web Data Commons refresh

The weekly **Web Data Commons employer discovery** workflow resolves the newest dated release from the official WDC directory, follows its JobPosting subset index, downloads all listed shards, scans provenance URLs, and imports up to 5,000 unverified employer domains in 50-candidate requests below the import endpoint's 2 MiB request limit. The scanner atomically checkpoints completed shards and resumes them when the same release and shard set are supplied again; `--reset` discards the local checkpoint. Up to 256 shards are accepted per run. Successfully processed releases are cached so unchanged snapshots are skipped; manual dispatch supports a force-refresh option.

Set `MAXER_WDC_IMPORT_URL` and `MAXER_WDC_IMPORT_TOKEN` to enable automatic hosted import. Without those values, the workflow publishes a JSON artifact for Sources-page import. The optional `MAXER_WDC_JOBPOSTING_INDEX_URL` variable pins a release, and `MAXER_WDC_JOBPOSTING_SHARD_URLS` supplies explicit shards.

The current WDC corpus is historical Common Crawl data, not live vacancy data. New published WDC releases are detected automatically, but the publication cycle is controlled by WDC.

Discovered domains remain unverified and disabled. The corpus does not prove current vacancies, canonical careers URLs, or permission to crawl.


## Employer directory freshness

The worker checks a bounded batch of up to 20 supported public ATS directory entries every 30 minutes, starting 30 minutes after process startup so routine restarts and graceful shutdowns are not held open by optional background verification. Successful checks update the live posting count and verification timestamp. Failures are retained as diagnostics and do not delete or disable a board. Tenant-specific ATS and generic career-page entries are excluded from automated probing.

## Resumable public-page crawling and duplicate protection

Public career-page crawls persist both sitemap and page-queue progress in the source crawl cursor. The current sitemap/page is checkpointed before its request, and newly discovered URLs and extracted postings are committed together after processing. A worker restart resumes from the unfinished sitemap or page rather than restarting the entire traversal.

Fetched postings are staged separately from the page cursor. When a crawl completes, its checkpoint enters a ready-to-ingest phase and remains durable until the normal job-ingestion path has persisted the batch and acknowledges it. If the process stops between crawling and ingestion, the next run replays the staged postings without refetching the pages. Incomplete crawls retain their cursor and are scheduled for a one-minute continuation; ordinary source refresh cadence resumes after the queue is exhausted.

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

## Batch source-policy review

`POST /api/sources/policies/bulk` accepts up to 25 individually evidenced source approvals. Every entry needs its own HTTPS evidence URL and permission basis. The request must set `confirmOwnerReview: true`. Batch approval grants only job discovery, detail fetch, storage, and display capabilities supported by the adapter; it never grants application submission or form automation.

Discovery alone is not permission. Review each source's evidence before using the batch endpoint.

## Live adapter verification

The workflow `.github/workflows/live-source-smoke.yml` remains an explicit opt-in test. Supply only employer boards that you are authorized to test. Tenant-specific providers require an HTTPS evidence URL and explicit authorization confirmation. A successful CI fixture test is not a substitute for a live tenant smoke test.

## JavaScript-rendered job pages and imports

The Chromium extension runs on the active tab after the page has rendered and reads JobPosting JSON-LD and Microdata only after the user clicks its capture action. It can save up to 50 postings from the current page, including job cards that lack structured markup when the page exposes semantic card/link cues. It does not bypass access controls or submit applications.

The existing authenticated CSV/bookmark importer and allowlisted inbound job-alert webhook remain available. Email forwarding providers can POST parsed email fields or a raw RFC 822/MIME message (`message/rfc822`) to `/api/inbound/job-alert`; Maxer decodes multipart plain-text/HTML bodies, checks the exact sender allowlist, and imports bounded HTTPS links. Direct IMAP/POP mailbox polling is available for providers that expose TLS mailbox access; OAuth2/XOAUTH2 and legacy app-password authentication are supported.

## Direct job-alert mailbox polling

The worker checks configured IMAPS and/or POP3S mailboxes every five minutes. Both transports require verified TLS; plaintext POP3/IMAP and STARTTLS fallback are not used. Credentials are read from the process environment and never stored in the application database. XOAUTH2 can use a short-lived access token directly or refresh an OAuth2 refresh token at a configured HTTPS token endpoint. Messages are fetched without deleting them, sender allowlist validation is shared with the inbound webhook, links are capped and imported through the existing robots/DNS/access-challenge checks, and message UID plus SHA-256 content hash are persisted for deduplication.

Supported process environment variables:
- IMAPS password mode: `MAXER_EMAIL_IMAP_HOST`, `MAXER_EMAIL_IMAP_USER`, `MAXER_EMAIL_IMAP_PASSWORD`; optional `MAXER_EMAIL_IMAP_PORT` (default 993) and `MAXER_EMAIL_IMAP_FOLDER` (default `INBOX`). OAuth mode: `MAXER_EMAIL_IMAP_ACCESS_TOKEN`, or `MAXER_EMAIL_IMAP_OAUTH_REFRESH_TOKEN`, `MAXER_EMAIL_IMAP_OAUTH_CLIENT_ID`, `MAXER_EMAIL_IMAP_OAUTH_CLIENT_SECRET`, and optional `MAXER_EMAIL_IMAP_OAUTH_TOKEN_URL` (defaults to Google's token endpoint).
- POP3S password mode: `MAXER_EMAIL_POP3_HOST`, `MAXER_EMAIL_POP3_USER`, `MAXER_EMAIL_POP3_PASSWORD`; optional `MAXER_EMAIL_POP3_PORT` (default 995). OAuth mode: `MAXER_EMAIL_POP3_ACCESS_TOKEN`, or `MAXER_EMAIL_POP3_OAUTH_REFRESH_TOKEN`, `MAXER_EMAIL_POP3_OAUTH_CLIENT_ID`, `MAXER_EMAIL_POP3_OAUTH_CLIENT_SECRET`, and optional `MAXER_EMAIL_POP3_OAUTH_TOKEN_URL`.
- Both transports share `MAXER_EMAIL_IMPORT_ALLOWED_SENDERS`. Messages from other senders are recorded as rejected and are not imported.

