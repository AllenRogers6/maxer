# Independent security assessment report template

Use this template with the [assessment scope](external-assessment-scope.md). The assessor must be independent of the implementation team. This template is not evidence that an assessment has occurred.

Keep the full report, sensitive exploit details, logs, and proof-of-concept material in a restricted location. Do not commit secrets, personal data, exploit payloads, or detailed vulnerability reproduction steps to the public repository. Commit only a sanitized report reference and approved summary.

## Assessment identity and independence

- Assessor / organization:
- Engagement lead:
- Independence statement (no implementation or remediation ownership):
- Written authorization / rules-of-engagement reference:
- Assessment dates:
- Report date:
- Report version:
- Restricted report location:

## Target and coverage

- Maxer release/version:
- Source commit:
- Build artifact identifiers and SHA-256:
- Operating systems and versions:
- Deployment mode and configuration:
- Staging environment identifier:
- Test accounts/data (synthetic only):
- Explicit exclusions and reasons:

| Scope area | Reviewed | Methods performed | Not tested / limitations | Evidence reference |
| --- | --- | --- | --- | --- |
| Authentication and session boundaries |  |  |  |  |
| Database encryption, keys, and migration recovery |  |  |  |  |
| Credential Vault and encrypted answer storage |  |  |  |  |
| Browser automation, SSRF, and egress enforcement |  |  |  |  |
| Plugin isolation and capability boundaries |  |  |  |  |
| Local AI model/runtime handling and isolation |  |  |  |  |
| Uploads, profile data, diagnostics, and backups |  |  |  |  |
| Desktop packaging, updates, and artifact integrity |  |  |  |  |

## Executive summary

- Overall assessment conclusion:
- Highest confirmed severity:
- Critical/high findings:
- Important systemic weaknesses:
- Areas with no findings but limited coverage:
- Residual risks:
- Recommended release decision:

## Findings register

Add one row per confirmed finding. Use the restricted report for sensitive detail; the public record should contain only a sanitized identifier, severity, component, state, and evidence reference.

| ID | Severity | Component | Sanitized title | Impact summary | Status | Remediation commit | Retest date/result | Evidence reference |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |  |  |

Severity definitions and accepted-risk authority:
- Critical:
- High:
- Medium:
- Low:
- Informational:

## Remediation and retest

For every confirmed finding, record the affected release commit, remediation owner, fix commit, regression test, independent retest method, retest result, and any residual risk. A finding is not closed solely because a fix was merged.

| Finding ID | Fix commit | Regression coverage | Independent retest evidence | Retest result | Residual risk accepted by/date |
| --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |

## Sign-off

- Assessor conclusion and date:
- Assessor limitations and areas not tested:
- Release owner review and date:
- Unresolved findings and accepted-risk rationale:
- Final release decision:

The independent security gate remains open until the assessor's report is delivered, all critical/high findings are remediated or formally rejected with documented risk acceptance, required retests pass, and the release owner signs off.
