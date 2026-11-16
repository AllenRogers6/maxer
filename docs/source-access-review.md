undefined

### UKG Pro Recruiting public board search

UKG Pro Recruiting boards can expose their public search results through a POST to `{tenant}/JobBoard/{boardId}/JobBoardView/LoadSearchResults` using bounded `Top`/`Skip` paging. Maxer caps each run at 10 pages of 50 and records the public OpportunityDetail URL for subsequent availability checks. This is an observed public board endpoint, not a vendor-supported general API; it remains behind per-employer source approval and robots.txt review. The request shape and pagination are described in the current public-board technical reference: https://cleanjobdata.com/articles/how-to-scrape-ukg-job-listings.


External browser and inbound-email bearer secrets shorter than 32 characters are rejected at runtime. Use separate random values for each endpoint (for example, `openssl rand -hex 32`). The authenticated WDC discovery import endpoint also enforces a 2 MiB request-body cap.


### Paylocity Recruiting Job Feed V2

Paylocity's documented Job Feed V2 returns JSON for published jobs at `/recruiting/v2/api/feed/jobs/{guid}`. Maxer detects the GUID from a public Recruiting board URL, maps the documented title, job ID, display/apply URLs, location, description, publication date, and job types, and limits one feed response to 5,000 records. The request remains subject to source approval and robots/request-budget checks. Official documentation: https://recruiting.paylocity.com/Recruiting/v2/api/feed/documentation.
