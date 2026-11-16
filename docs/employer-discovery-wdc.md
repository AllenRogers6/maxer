# Web Data Commons employer discovery

Maxer has a scheduled workflow that resolves and scans the official Web Data Commons (WDC) Schema.org JobPosting subset. The default source is the December 2024 class-specific dataset index. It contains 14 N-Quads chunks (approximately 4.86 GB compressed). The scanner reads the fourth quad term as the source-page URL, aggregates candidate employer domains, and exports at most 1,000 candidates.

The weekly workflow resolves the official WDC JobPosting directory index itself; no shard URL list is required. To use a different official release, set the repository variable `MAXER_WDC_JOBPOSTING_INDEX_URL` to the release's JobPosting subset directory. Alternatively, provide explicit shard URLs with the workflow_dispatch input or `MAXER_WDC_JOBPOSTING_SHARD_URLS`; supplied URLs must remain inside the official WDC JobPosting directory.

## Importing discoveries

For automatic insertion into a hosted Maxer instance, set repository variable `MAXER_WDC_IMPORT_URL` and secret `MAXER_WDC_IMPORT_TOKEN`. Configure the same high-entropy token (at least 32 bytes of entropy) as `MAXER_WDC_IMPORT_TOKEN` in Maxer. Without those settings, the workflow still publishes a 14-day artifact that can be imported using **Import Web Data Commons discoveries** on the Sources page.

The dataset is a historical Common Crawl-derived snapshot, not a live job feed. Its observed record counts are discovery signals only; they may include expired jobs, duplicates, inactive employers, and pages that are no longer accessible. WDC publication dates do not update daily.

Discovered domains are stored as unverified, disabled career-page candidates. They are never auto-enabled, fetched, or granted source permissions. Verify each employer's canonical careers URL and complete the source-access review before crawling.
