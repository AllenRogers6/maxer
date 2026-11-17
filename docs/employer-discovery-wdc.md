# Web Data Commons employer discovery

Maxer has a scheduled workflow that discovers the newest dated Web Data Commons (WDC) release from the official dataset directory, resolves its Schema.org JobPosting subset, downloads the listed N-Quads shards, and scans posting provenance URLs for employer candidates.

## Release and scan behavior

- The scanner accepts up to 256 ordered JobPosting shards.
- Checkpoint state records the release, ordered shard list, current shard, and in-shard line offset. The default in-shard checkpoint interval is 10,000 lines; use `--checkpoint-lines` to change it.
- Resume validates the release and shard metadata before continuing. A completed shard or previously checkpointed line range is not counted twice.
- RDF subject URLs and named-graph provenance are used as posting provenance; Schema.org type URLs are not mistaken for employer domains.
- The workflow can export/import up to 5,000 ranked, unverified employer candidates. Candidate imports are bounded and do not convert historical postings into live vacancy counts.
- Fault-injection tests interrupt a large shard after a durable in-shard checkpoint and verify the scanner resumes without double-counting.
- The scheduled workflow caches successfully processed releases and skips unchanged snapshots unless manually dispatched with force refresh.

## Configuration

- Repository variable `MAXER_WDC_JOBPOSTING_INDEX_URL` can pin an official JobPosting subset directory.
- Repository variable `MAXER_WDC_JOBPOSTING_SHARD_URLS` or the manual `shard_urls` input can supply explicit shards.
- Repository variable `MAXER_WDC_IMPORT_URL` and secret `MAXER_WDC_IMPORT_TOKEN` enable automatic remote import. Configure the same high-entropy token (at least 32 bytes of entropy) on Maxer.
- Without remote-import credentials, the workflow publishes a JSON artifact for owner-reviewed import.
- `MAXER_WDC_MAX_LINES` limits the number of input lines scanned by scheduled runs; the configured default is one billion.

## Historical-data limitation

WDC is a historical Common Crawl dataset, not a live job feed. Its JobPosting subset has contained multiple gigabytes of data and millions of source URLs; these are not current openings. New releases are detected when WDC publishes them, but the publication cycle is controlled by WDC. See the [official release statistics](https://webdatacommons.org/structureddata/2024-12/stats/schema_org_subsets.html) and [dataset series](https://webdatacommons.org/structureddata/).

Discovered domains remain unverified and disabled. Historical WDC data does not prove a current careers URL, an active vacancy, or permission to crawl.

## Employer verification

The employer directory learns candidates from both WDC and current ingested postings. Verification runs in bounded batches with HTTPS, public-DNS, same-host, robots.txt, redirect-refusal, response-size, and access-challenge checks. It records same-host canonical career URLs, detected supported ATS links, and vacancy counts only when public posting data supports a defensible count.

Verification does not enable a source, grant permission, or import a tenant's private data. Tenant-specific ATS feeds require current owner-approved read capabilities. A discovered candidate must be reviewed and enabled separately before it can be collected.
