# Greenhouse and Lever source access review

**Reviewed:** 2026-11-10  
**Scope:** Maxer's read-only public job-posting requests. This is a technical documentation review, not legal advice or confirmation of permission for a particular employer board.

## Greenhouse

Maxer uses `GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true`.

Greenhouse documents that GET endpoints on the Job Board API expose public job-board data and do not require authentication. The API is described as a way to export public jobs for custom career sites and job boards. Greenhouse's current support overview also says requests may be rate-limited for security and traffic reasons. The reviewed documentation does not publish a universal numeric request rate for the public Job Board endpoint.

Use only a board token taken from the employer's public careers page. Do not use the authenticated Harvest API or attempt application submission.

## Lever

Maxer uses `GET https://api.lever.co/v0/postings/{site}?mode=json`.

Lever distinguishes the publicly accessible Postings API, which exposes a company's published postings and is used to build a custom jobs page, from the authenticated Lever API, which exposes broader account data. Keep the adapter on the public Postings endpoint; do not use authenticated Data API endpoints or request confidential, internal, draft, candidate, or other account data.

Lever's general authenticated API documentation describes a default limit of 10 requests per second per API key, but that is not a published quota for the unauthenticated public Postings endpoint. The same documentation describes HTTP 429 responses and recommends exponential backoff. Do not treat the API-key limit as permission to send public Postings requests at that rate.

## Maxer operating boundary

- Add only a board/site identifier found on that employer's official, publicly accessible careers page.
- Use only the public read-only endpoints above. Do not add credentials, Harvest/Data API access, private/internal boards, or application-submission calls.
- Keep retrieved content local to the user's Maxer instance; this integration is not a redistribution or republication service.
- The scheduler enforces a minimum configured interval of 60 minutes. When every enabled source fails, scheduled searches use a 5-to-60-minute exponential retry backoff; partial failures are recorded and retried on the next configured interval. Manual searches can still be started separately, and there is no per-board cooldown. Avoid repeated manual refreshes and stop refreshing a source that returns HTTP 429 or an access-denied response.
- Exact public-endpoint quotas and terms for every individual employer board were not established by this review. Public API availability is not a blanket license for bulk harvesting or republication. If a board owner or provider objects, disables access, or sets additional conditions, remove/disable that source and follow those conditions.

## Official references

- [Greenhouse Job Board API](https://docs.greenhouse.io/job-board)
- [Greenhouse API overview](https://support.greenhouse.io/hc/en-us/articles/10568627186203-Greenhouse-API-overview)
- [Lever API FAQ](https://hire.lever.co/developer/support)
- [Lever developer documentation](https://hire.lever.co/developer/documentation)
