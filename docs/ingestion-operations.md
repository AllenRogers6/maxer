# Job ingestion operations

## Web Data Commons refresh

The scheduled **Web Data Commons employer discovery** workflow scans selected official WDC JobPosting N-Quads shards and imports unverified candidate domains.

1. Add the repository variable `MAXER_WDC_JOBPOSTING_SHARD_URLS` with newline-separated HTTPS `.gz` JobPosting shard URLs from the WDC Schema.org subset release. Keep the list to 14 or fewer shards per run.
2. Set the repository variable `MAXER_WDC_IMPORT_URL` to the Maxer base URL and secret `MAXER_WDC_IMPORT_TOKEN` to a random value with at least 32 bytes of entropy. Configure the same token as `MAXER_WDC_IMPORT_TOKEN` in Maxer.
3. The workflow runs weekly. It stores an artifact even when the remote import is not configured, so local instances can use the existing Sources-page import.
4. Discovered domains remain unverified and disabled. WDC counts are historical discovery signals, not current vacancy counts or proof of collection permission.

The official WDC Schema.org JobPosting subset is several gigabytes. The workflow intentionally requires selected shard URLs instead of downloading the full corpus on every run. WDC's published corpus is not a live feed; a refresh cannot make its underlying crawl date newer than the latest WDC release.

## Employer directory freshness

The worker checks a bounded batch of up to 12 supported public ATS directory entries per hour. Successful checks update the live posting count and verification timestamp. Failures are retained as diagnostics and do not delete or disable a board. Tenant-specific ATS and generic career-page entries are excluded from automated probing.

## Batch source-policy review

`POST /api/sources/policies/bulk` accepts up to 25 individually evidenced source approvals. Every entry needs its own HTTPS evidence URL and permission basis. The request must set `confirmOwnerReview: true`. Batch approval grants only job discovery, detail fetch, storage, and display capabilities supported by the adapter; it never grants application submission or form automation.

Discovery alone is not permission. Review each source's evidence before using the batch endpoint.

## Live adapter verification

The workflow `.github/workflows/live-source-smoke.yml` remains an explicit opt-in test. Supply only employer boards that you are authorized to test. Tenant-specific providers require an HTTPS evidence URL and explicit authorization confirmation. A successful CI fixture test is not a substitute for a live tenant smoke test.

## JavaScript-rendered job pages and imports

The Chromium extension runs on the active tab after the page has rendered and reads JobPosting JSON-LD and Microdata only after the user clicks its capture action. It can save multiple postings from the current page. It does not bypass access controls or submit applications.

The existing authenticated CSV/bookmark importer and allowlisted inbound job-alert webhook remain available. Email forwarding providers can POST parsed email fields to `/api/inbound/job-alert`; the endpoint requires a high-entropy bearer token and exact sender allowlisting.
