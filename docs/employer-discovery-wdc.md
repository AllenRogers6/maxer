# Web Data Commons employer discovery

Maxer can mine locally downloaded Web Data Commons structured-data JobPosting N-Quads shards to discover domains that publish JobPosting markup. The scanner is offline: it does not download the corpus, crawl discovered hosts, or auto-enable any source.

Download selected JobPosting N-Quads shards from a Schema.org structured-data release, then run:

```sh
node scripts/discover-employers-wdc.mjs --out employers.json --limit 1000 /path/to/shard-0001.nq.gz /path/to/shard-0002.nq.gz
```

The output contains candidate domains, observed JobPosting record counts, and sample URLs. Counts are discovery signals, not active-vacancy counts. The corpus is historical and may include expired postings, duplicate pages, and inactive domains. Verify each employer and current careers page, then complete source-policy approval before configuring a board. Process selected shards locally rather than loading the full multi-terabyte corpus into Maxer's database.


## Importing WDC employer discoveries into Maxer

After scanning shards, POST the resulting candidate list to the authenticated `/api/employer-boards/discoveries` endpoint. Maxer stores candidate domains as unverified career-page entries in the searchable employer directory. They are not automatically enabled or treated as authorized feeds; operators must verify the employer's canonical careers URL and complete source access review before crawling.


The scanner exports at most 1,000 ranked candidates by default (and never more than the import endpoint's 1,000-candidate limit). It also caps sample/file metadata to keep the JSON upload bounded. On the Sources page, use **Import Web Data Commons discoveries** to upload the generated JSON. The import creates searchable, unverified candidates; it does not add enabled sources or approve collection.
