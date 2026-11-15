# Web Data Commons employer discovery

Maxer can mine locally downloaded Web Data Commons structured-data JobPosting N-Quads shards to discover domains that publish JobPosting markup. The scanner is offline: it does not download the corpus, crawl discovered hosts, or auto-enable any source.

Download selected JobPosting N-Quads shards from a Schema.org structured-data release, then run:

```sh
node scripts/discover-employers-wdc.mjs --out employers.json /path/to/shard-0001.nq.gz /path/to/shard-0002.nq.gz
```

The output contains candidate domains, observed JobPosting record counts, and sample URLs. Counts are discovery signals, not active-vacancy counts. The corpus is historical and may include expired postings, duplicate pages, and inactive domains. Verify each employer and current careers page, then complete source-policy approval before configuring a board. Process selected shards locally rather than loading the full multi-terabyte corpus into Maxer's database.
