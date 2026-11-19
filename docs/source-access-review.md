# Source access and provider review

## Core rule

Adapter support, board discovery, and public reachability do not themselves grant permission. Maxer keeps source access separate from application-destination automation. A read-only job-feed approval must never be interpreted as permission to log in, fill an application, upload documents, or submit an application.

Before a source is enabled, confirm that the intended collection, storage, attribution, retention, and display are allowed by the source's documentation, terms, license, and/or direct authorization. Store HTTPS evidence and grant only the supported capabilities that were actually reviewed.

## Public and documented feeds

The following adapters use public employer boards or documented feed/API surfaces. Their access still depends on the specific endpoint and its terms:

- Greenhouse, Lever, Ashby, SmartRecruiters, Workday
- Workable, Personio, Breezy, Recruitee, Teamtailor
- Jobicy, Remote OK
- Optional documented aggregator/government APIs: Adzuna, USAJOBS, CareerOneStop, and Jooble

Some API-backed providers require operator-supplied credentials. Credentials belong in protected environment configuration, not source identifiers or committed files. An API key is not proof that an account has permission for every product/API scope.

## Tenant-specific ATS integrations

The following employer-level adapters require the tenant's public-board capability and any applicable source-access policy review:

- BambooHR
- JazzHR
- Rippling
- Paylocity Recruiting Job Feed V2
- UKG Pro Recruiting
- Oracle Recruiting
- SAP SuccessFactors
- iCIMS
- NEOGOV

For these providers, identify the exact employer/tenant and board. Confirm that the employer has published the feed for public use or that the operator has documented authorization. Approval records must cover only job discovery, detail fetch, storage, and display as applicable. Expired evidence blocks collection. The generic provider hostname is not a substitute for a tenant-specific board identifier.

Paylocity documents its Recruiting Job Feed V2 at [the official feed documentation](https://recruiting.paylocity.com/Recruiting/v2/api/feed/documentation). The UKG Pro Recruiting public search request shape currently used by the adapter is observed on public boards but is not represented as a vendor-supported general API; it remains subject to per-employer review and robots checks.

## Public career-page collection

Generic public-page collection is intentionally narrower than an ATS API. Maxer validates HTTPS URLs, resolves public DNS, restricts requests to the approved same-host scope, honors robots.txt and configured budgets, bounds page count/response size/time, refuses unsafe redirects, and detects access challenges. The collector extracts public Schema.org JobPosting JSON-LD and Microdata. Discovery candidates remain disabled until reviewed. No private endpoints, authentication bypass, CAPTCHA/MFA bypass, proxy disguise, or bot-detection evasion is allowed.

## Live verification

The live-source verifier tests only explicitly configured boards and classifies provider results separately from permission checks. An `ok` result means the listed board returned at least one normalized posting for the test query; an empty result proves reachability only. A successful smoke test does not broaden or permanently approve a source policy. Each provider needs its own board identifier, and tenant-specific sources need the appropriate permission evidence. See [live-source-verification.md](live-source-verification.md).

## Workspace defaults and per-source overrides

**Settings → Source permission defaults** defines the starting policy for the four job-feed operations: discover listings, fetch job details, store job records, and display collected jobs. The defaults apply to documented ATS/API adapters, tenant-specific ATS sources, reviewed public career pages, and custom RSS, Atom, or JSON feeds.

Sources inherit the workspace defaults until an individual source is changed on the Sources page. Custom feeds have their own permission editor in the custom-feed list. Each operation can continue to inherit the global setting or use an explicit source-specific allow/deny override. Changes to an inherited global default take effect for every source still inheriting it; explicit overrides remain unchanged.

These defaults are operational controls, not authorization. They do not approve an unreviewed source, override a restricted/revoked policy, or replace HTTPS evidence, permission basis, robots checks, or source review. A protected source still requires its own evidence-backed approval before fetching is enabled. Turning a global job-feed operation off blocks that operation even when a source was previously enabled.

Custom board links are manual bookmarks and are not fetched as job feeds. Browser assistance, application autofill, document attachment, screening assistance, and submission permissions are managed separately for the exact employer and host under Application Sessions. Job-feed defaults never grant those application permissions.

## Application automation boundary

Application access is a separate capability. Public job-feed APIs and employer board listings do not authorize browser sign-in, application form filling, file upload, screening-answer automation, or submission. Those actions require exact-host and action-specific review. Where permission is absent or uncertain, Maxer stops and hands control to the user. It does not bypass CAPTCHA, MFA, bot detection, rate limits, access controls, or provider restrictions.
