# Live provider verification

Fixture-based adapter tests validate request construction and parsing. Live verification is separate: it makes bounded, read-only requests only to provider boards explicitly listed by the operator and checks whether each adapter normalizes real job records.

## Supported providers

Use `npm run verify:live-sources -- --list` to list every provider adapter, its endpoint host, official documentation link, required permission review, and required API credentials. The matrix covers Greenhouse, Lever, Ashby, SmartRecruiters, Breezy, Recruitee, Teamtailor, Workday, Workable, Personio, Jobicy, Remote OK, Adzuna, USAJOBS, CareerOneStop, Jooble, BambooHR, JazzHR, Rippling, Paylocity, UKG, Oracle Recruiting, SuccessFactors, iCIMS, and NEOGOV. Generic `public_page` sources are intentionally excluded.

## Run live verification

Set `.env` to the exact boards you are authorized to test:

```env
MAXER_LIVE_SOURCE_TESTS=1
MAXER_LIVE_SOURCE_BOARDS=greenhouse=<board-slug>;lever=<site-slug>;ashby=<board-slug>
MAXER_LIVE_SOURCE_QUERY=customer service
MAXER_LIVE_SOURCE_LOCATION=United States
MAXER_LIVE_SOURCE_REQUIRE_RESULTS=1
MAXER_LIVE_SOURCE_REPORT_PATH=var/reports/live-source-verification.json
```

Then run `npm run verify:live-sources`. The board list is semicolon-separated `kind=identifier` pairs, with a maximum of 50 entries. The adapters validate each identifier and use their provider-specific endpoints.

BambooHR, JazzHR, Rippling, Paylocity, UKG, Oracle Recruiting, SuccessFactors, iCIMS, and NEOGOV require approved source-access capabilities. An existing policy may be used as-is. Otherwise, a disabled source can receive a one-hour temporary approval only when `MAXER_LIVE_SOURCE_AUTHORIZED=true`, `MAXER_LIVE_SOURCE_POLICY_EVIDENCE_URL` is HTTPS, and `MAXER_LIVE_SOURCE_PERMISSION_BASIS` identifies the permission basis. An enabled source without an approved policy is not temporarily approved by this script. Test sources are created disabled and are never automatically enabled.

Adzuna, USAJOBS, CareerOneStop, and Jooble require their respective API credential environment variables. Missing credentials are reported by variable name; values are never included in the report.

## Report statuses

- `ok`: at least one record was returned and normalized. This counts as a verified live board.
- `empty`: request completed, but no matching records were returned. Endpoint reachability was confirmed; parser verification was not. Set `MAXER_LIVE_SOURCE_REQUIRE_RESULTS=1` to fail on empty boards.
- `parse-warning`: records were returned but none were normalized.
- `credentials-required` / `policy-required`: the provider was not queried.
- `failed`: provider request or response processing failed.
- `invalid` / `duplicate`: the board specification needs correction.

The JSON report contains per-board counts, durations, redacted errors, and a provider coverage matrix. An optional report file is written with owner-only permissions. Credentials, secrets, and sensitive query parameters are redacted.

The script does not submit applications, enable sources, or run broad employer discovery. It tests only the explicitly listed boards. Keep the resulting report as evidence of live provider coverage.

## Current evidence

One public Rippling board has previously been reported as verified. No other provider should be marked live-verified until its own board produces an `ok` result. Other providers still need their own authorized board identifiers and, where required, permission evidence or API credentials.
