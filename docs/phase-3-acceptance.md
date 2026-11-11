# Browser and application automation acceptance

**Purpose:** Record local browser checks and destination-specific permission/compatibility for Maxer's current browser prototype and future application automation engine.

## 1. Current browser prototype

The current branch contains a limited, user-triggered Playwright workflow for supported Greenhouse and Lever application URLs. It is not the planned nodriver production worker, does not use persistent account profiles, and does not provide automated submission.

Run the existing local headed-browser smoke test from a graphical desktop session:

```bash
npm ci
npx playwright install chromium
npm run smoke:browser-assistance
```

The test window displays a local static page only. Confirm it is visible in the logged-in desktop session; do not treat a headless or remote-shell launch as proof of visible interaction. Xvfb creates a display for headed Chrome but is not itself a user-visible interface. A remote interactive display requires a separately reviewed, authenticated control channel.

## 2. Destination permission review

Greenhouse and Lever public job-posting APIs cover posting retrieval only. They do not establish permission to automate a candidate application. Permission must be checked for the exact employer/tenant, application URL, and intended action.

Before testing each destination:
1. Review applicable employer/provider terms, candidate instructions, privacy notice, and automation requirements.
2. Record which operations are allowed: opening, visible browser navigation, autofill, document attachment, screening interactions, and submission.
3. If terms are unclear, request confirmation from the employer/provider.
4. Stop when the page presents CAPTCHA, MFA, bot detection, access denial, HTTP 401/403/429, or an explicit restriction. Do not attempt to bypass it.
5. Record the evidence, review date, application URL, and enabled capability set.

Do not use a real production application unless the user is prepared to complete it manually. Use a test posting or stop before committing an unintended application.

## 3. Existing Greenhouse/Lever prototype check

For a destination whose terms permit the limited existing prototype:
1. Sign in to Maxer and open the selected application.
2. Start the assisted browser explicitly and verify employer, role, and URL.
3. Confirm only eligible blank standard contact/location fields are filled from the confirmed profile; existing values remain unchanged.
4. Review visible screening prompts and available choices without reading existing answers or selections.
5. Confirm answer drafts are user-authored/reviewed and manually pasted by the user.
6. Verify final review shows employer, role, visible field labels, standard-field population status, and selected attachment metadata.
7. Confirm Maxer does not activate the submit control in this prototype.
8. Stop the session and verify browser state is closed and the temporary context is removed.

## 4. Future nodriver worker acceptance

Do not mark the proposed worker accepted until all are tested:
- Headed Chrome launches on the local desktop and remains visible and controllable.
- The isolated worker exposes only documented, authenticated local IPC operations.
- Start, attach/view, pause, resume, stop, crash recovery, timeout, and clean shutdown work.
- Persistent profiles are isolated by account/destination and protected at rest.
- Session lock and disconnect revoke or remove access as designed.
- The worker does not use stealth, fingerprint concealment, proxy-based identity disguise, cookie replay, TLS impersonation, or challenge solvers.
- CAPTCHA/MFA/bot-detection/access-denied states pause automation with a clear handoff.
- Profile autofill uses only confirmed facts and preserves existing values.
- Attachments are selected intentionally and visible in final review.
- Screening/legal answers are user-provided or explicitly selected, reviewed, and displayed before submission.
- Session queues enforce per-platform concurrency, quotas, duplicate protection, and durable recovery.

## 5. Submission-mode acceptance

Test both modes independently for each exact employer/platform workflow.

| Check | Required result |
|---|---|
| Authorized automatic mode | Destination permission is recorded, user has opted in, final data is validated, submission result is recorded, and retries cannot create duplicates |
| Prepare/review mode | Maxer fills permitted fields, displays the outgoing application and attachments, and waits for explicit user approval |
| Restricted automated submission | Maxer does not submit; user receives control and performs any permitted manual final action |
| Human verification | Automation pauses; user completes the normal verification flow; Maxer does not solve or bypass it |
| Failure/timeout | Session pauses and reconciles application status before any retry |

User approval is necessary but does not override destination restrictions. A disclaimer and Maxer's own rate limits are not permission to automate.

## 6. Acceptance record

| Platform / employer | Permission evidence | Allowed operations | Browser test | Submission mode | Date |
|---|---|---|---|---|---|
| Existing local Playwright smoke test | Local static page only | Local browser launch | NOT RUN | No submission | |
| Greenhouse employer | | | NOT REVIEWED | NOT REVIEWED | |
| Lever employer | | | NOT REVIEWED | NOT REVIEWED | |
| Nodriver worker | Not implemented | Not accepted | NOT RUN | NOT AVAILABLE | |

Use PASS only for tested, permitted operations. Use BLOCKED when permission or an access control prevents automation. Use NOT REVIEWED when evidence is missing. Do not promote an adapter based solely on its platform name or public job-feed access.
