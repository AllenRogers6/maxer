# Live provider verification

Fixture-based tests validate provider request construction and response parsing without contacting external services. Live verification is a separate, opt-in check. It makes bounded, read-only requests only to boards explicitly listed by the operator.

## Inspect the provider catalog

The adapter catalog in the code is the source of truth for supported provider kinds, endpoint hosts, documentation links, required credentials, and permission requirements. Do not maintain a second static provider list here.

```bash
npm run verify:live-sources -- --list
```

Use the output to inspect a provider before configuring a board. Adapter recognition or a successful request does not authorize collection; review the source's terms and required access policy first. See [source access review](source-access-review.md).

## Configure an authorized test

Add only board identifiers you are authorized to test to the local, untracked `.env` file:

```env
MAXER_LIVE_SOURCE_TESTS=1
MAXER_LIVE_SOURCE_BOARDS=greenhouse=<board-slug>;lever=<site-slug>;ashby=<board-slug>
MAXER_LIVE_SOURCE_QUERY=customer service
MAXER_LIVE_SOURCE_LOCATION=United States
MAXER_LIVE_SOURCE_REQUIRE_RESULTS=1
MAXER_LIVE_SOURCE_REPORT_PATH=var/reports/live-source-verification.json
```

The board list is semicolon-separated `kind=identifier` pairs, with a maximum of 50 entries. Use identifiers and kinds shown by the provider catalog; the examples are illustrative.

Run:

```bash
npm run verify:live-sources
```

Some providers require credentials or separately reviewed source-access capabilities. The verifier reports missing prerequisites without printing secret values. Its temporary authorization behavior is limited and must be backed by current HTTPS evidence; it does not override provider terms or destination restrictions. Test sources are not automatically enabled.

## Interpret results

- `ok`: at least one record was returned and normalized for the tested board.
- `empty`: the request completed but returned no matching records. This proves reachability only, not parser coverage.
- `parse-warning`: records were returned but none could be normalized.
- `credentials-required` / `policy-required`: the board was not queried because a prerequisite is missing.
- `failed`: the request or response processing failed.
- `invalid` / `duplicate`: the board specification needs correction.

The optional JSON report includes per-board counts, durations, redacted errors, and coverage results. Store it as operational evidence for that exact board and test date. A past successful test is not a permanent guarantee that a provider or board remains available.

The verifier does not submit applications, enable sources, or perform broad employer discovery. Run it only against explicitly listed boards you are authorized to test.
