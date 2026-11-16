# Web Data Commons employer discovery

Maxer has a weekly workflow that automatically discovers the newest dated Web Data Commons (WDC) release from the official dataset directory. It resolves that release's Schema.org JobPosting subset, downloads every listed N-Quads shard, scans posting provenance URLs (including blank-node subjects), and imports up to 1,000 candidate employer domains.

The workflow follows new dated releases added to the official WDC directory. Successfully processed release IDs are cached and unchanged releases are skipped; use the `force_refresh` dispatch input to reprocess a release.

Optional configuration:

- Repository variable `MAXER_WDC_JOBPOSTING_INDEX_URL` pins a specific official JobPosting subset directory.
- Repository variable `MAXER_WDC_JOBPOSTING_SHARD_URLS` or the manual `shard_urls` input supplies an explicit list of official WDC JobPosting shards.
- Repository variable `MAXER_WDC_IMPORT_URL` and secret `MAXER_WDC_IMPORT_TOKEN` enable automatic import into hosted Maxer. Configure the same high-entropy token (at least 32 bytes of entropy) as `MAXER_WDC_IMPORT_TOKEN` in Maxer.
- Without remote-import credentials, the workflow publishes a JSON artifact for Sources-page import.

The current WDC release is historical Common Crawl data. Its JobPosting subset contains roughly 4.86 GB across 14 shards and about 3.6 million source URLs; these are not active vacancy counts. New WDC releases are ingested automatically when published, but the corpus itself is not a live job feed. See the [official release statistics](https://webdatacommons.org/structureddata/2024-12/stats/schema_org_subsets.html) and [dataset series](https://webdatacommons.org/structureddata/).

Discovered domains remain unverified, disabled career-page candidates. Historical WDC data does not prove a current careers URL or permission to crawl.
