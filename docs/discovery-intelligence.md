# Discovery intelligence

## Matching and feedback

The recommendation model trains from pairwise comparisons inside a recommendation session. A saved or applied listing is preferred over a hidden/not-interested listing from the same session. Comparisons are session-bounded; there is no inference across unrelated sessions. A temporal session holdout is retained for validation, and the model remains unavailable until enough same-session pairs are available. Hard search exclusions and user-selected hard filters are applied by deterministic matching before recommendations are ranked.

Hiding a suggested role can record a reason. Maxer can return an optional suggestion such as reviewing blocked companies, seniority exclusions, minimum pay, or the search radius. Suggestions are informational only and never modify preferences automatically.

## Stale listings and canonical identity

Structured JobPosting `validThrough` is stored where the source exposes it. The availability worker prioritizes saved and applied jobs, checks application URLs before public-page URLs, and records definitive 404/410 or expired listings as closed. Older or repeatedly reposted listings are marked **likely stale**; this is a warning, not a claim that a job has closed.

Cross-source records are grouped by normalized employer, title, and location. Employer ATS source records receive canonical priority over aggregator records. Source links exposed on a job prefer the employer ATS record; application history and saved dispositions are not deleted when a duplicate is identified.

## Source budgets and incremental ingestion

Source request budgets are adjusted using recent duplicate rate, stale rate, and description completeness. Samples are confidence-weighted, adjustments are bounded, and the adapter's configured request rate remains a hard cap. Low-sample sources begin at a neutral budget rather than being penalized on one or two listings.

GET adapters using the shared HTTP cache send ETag and Last-Modified validators and reuse the cached response on HTTP 304. Job descriptions are replaced only when their content hash changes. Embedding batches compare the content and pipeline hash before computing vectors; unchanged vectors are only touched, not regenerated.

## Pay normalization

Pay ranges retain their currency and period (hour, day, week, month, year). Only explicit currency and pay-period evidence is normalized. The USD hourly matching path converts only when both the currency exchange rate and period conversion are known. Unknown or ambiguous pay remains unknown and does not fail an otherwise valid listing.

## Geography and remote region

US ZIP and Minnesota city lookup stays offline. Global city lookup is supported by an optional local GeoNames cities15000 file; see [data/GEONAMES.md](../data/GEONAMES.md). The worker geocodes each stored location once and saves coordinates in SQLite.

The Preferences page offers an optional **US-only remote** restriction. It applies only when a listing explicitly states a non-US region. A generic `Remote` label without a disclosed region remains eligible.

## New strong matches

The first authenticated home-page visit establishes the digest baseline. Subsequent visits show active, non-expired, non-stale jobs with a match score of at least 75 that arrived since that baseline. The digest is independent of the saved search query and does not change search preferences.
