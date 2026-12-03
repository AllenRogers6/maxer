# Independent security assessment scope

This document is the handoff scope for an assessor who is independent of Maxer's implementation. It is not a penetration-test report and does not claim an external assessment has occurred. Use the [assessment report template](assessment-report-template.md) to record scope coverage, findings, remediation, and retests without committing sensitive exploit details.

## Assessment objectives

Evaluate whether an attacker, malicious extension/plugin, compromised browser context, local unprivileged process, or malicious data source can cross Maxer's security boundaries, access another user's/workspace's information, execute unauthorized code, submit applications without required user approval, or defeat the stated encryption and recovery controls.

## In-scope components

1. **Authentication and session boundaries**
   - First-run owner creation, login, password verification, session issuance/rotation/expiry, local API origin checks, authorization on all API routes, deletion and recovery flows.
2. **Local database and key management**
   - SQLCipher configuration and initialization, key derivation/provisioning, OS keychain integration, key rotation, migration snapshots, backup/restore, workspace transfer, file permissions, and crash recovery.
3. **Credential Vault**
   - Encryption at rest, unlock/re-authentication, recovery archives, cached key invalidation, cross-process key epochs, credential-provider links, and application answer storage.
4. **Browser automation and egress**
   - Public URL validation, DNS/IP rebinding and redirect handling, loopback/private network restrictions, proxy boundaries, browser profile isolation, browser extension handoff, Playwright payload gating, exact-host permissions, and employer submission approval.
5. **Plugin isolation and integrations**
   - Package validation/signature expectations, sandbox capabilities, API scope boundaries, storage isolation, network access, extension communication, and malicious plugin updates.
6. **Local AI and imported content**
   - Model/runtime file handling, prompt injection from job descriptions and documents, data exfiltration paths, provider consent, model download verification, and separation of user-approved external AI from local inference.
7. **Document, profile, and backup data**
   - Resume upload parsing, path handling, file exports, evidence links, backups to external destinations, restore integrity, data deletion, logs/diagnostics, and accidental secret exposure.
8. **Desktop packaging and updates**
   - Electron context isolation, preload IPC validation, navigation/window policy, dependency integrity, update channel configuration, signing and artifact integrity.

## Required assessment methods

- Review the threat model and security-relevant architecture.
- Perform code review of the sensitive components above and inspect database migrations and platform packaging.
- Run authenticated and unauthenticated API tests, authorization boundary tests, and fuzz/negative-input tests on a controlled staging workspace.
- Test SSRF, redirect/DNS rebinding, path traversal, malicious uploads, prototype/serialization issues, injection, plugin escape, session fixation/replay, secret exposure, and improper state transitions where relevant.
- Inspect the exact application-submission payload and approval gate; do not submit to real employers during the assessment.
- Validate encryption and backup/restore behavior with synthetic data and test keys.
- Review dependency and build provenance, update integrity, and signing configuration.
- Re-test all confirmed findings after remediation.

## Safety and access constraints

- Use a separate staging build and isolated synthetic account/data.
- No production resumes, credentials, session cookies, private keys, or real employer submissions.
- Do not test public job boards, user devices, or third-party services without explicit written authorization.
- Agree on rules of engagement, source commit, test window, permitted networks, escalation contact, evidence handling, and data retention before testing.
- Store reports and exploit details in a restricted location; never commit secrets or live exploit payloads.

## Required deliverables

- Assessor identity and independence statement.
- Scope, source commit, binary/build identifiers, environment, and test dates.
- Executive summary and explicit coverage/limitations.
- Findings with severity, reproducibility, impact, affected component, supporting evidence, and remediation.
- A clear statement for each area that was not tested.
- Retest results for every finding and a residual-risk statement.
- Written sign-off from the release owner.

The independent security gate remains **open** until an external assessor completes the agreed scope, findings are triaged and remediated, and retest evidence is recorded. Automated security tests and an internal threat model are not substitutes.
