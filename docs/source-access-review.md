undefined

### UKG Pro Recruiting public board search

UKG Pro Recruiting boards can expose their public search results through a POST to `{tenant}/JobBoard/{boardId}/JobBoardView/LoadSearchResults` using bounded `Top`/`Skip` paging. Maxer caps each run at 10 pages of 50 and records the public OpportunityDetail URL for subsequent availability checks. This is an observed public board endpoint, not a vendor-supported general API; it remains behind per-employer source approval and robots.txt review. The request shape and pagination are described in the current public-board technical reference: https://cleanjobdata.com/articles/how-to-scrape-ukg-job-listings.
