# Browser and application automation acceptance

**Purpose:** Record local browser checks and destination-specific permission/compatibility for Maxer's current browser prototype and future application automation engine.

## 1. Current browser prototype

The branch contains user-triggered workflows for Greenhouse, Lever, Ashby, Workday, iCIMS, and SmartRecruiters, account-scoped encrypted browser profiles, a Playwright default driver, an experimental Nodriver worker, and durable application sessions. Encrypted answer drafts, final review, and explicit employer-permission gates exist. Users select attachments through the employer's own file chooser. This is not a claim of production acceptance: headed Nodriver Chrome, profile persistence, and destination-specific submission still require live testing and independent review.

Run the existing local headed-browser smoke test from a graphical desktop session:

```bash
npm ci
npx playwright install chromium
npm run smoke:browser-assistance
```

The test window displays a local static page only. Confirm it is visible in the logged-in desktop session; do not treat a headless or remote-shell launch as proof of visible interaction. Xvfb creates a display for headed Chrome but is not itself a user-visible interface. A remote interactive display requires a separately reviewed, authenticated control channel.

## 2. Destination permission review

Greenhouse and Lever public job-posting APIs cover posting retrieval only. They do not establish permission to automate a candidate application. Permission must be checked for the exact employer/tenant, application URL, and intended action.

The shared adapter registry validates the provider host, adds platform-specific form-container selectors with generic field fallbacks, and applies the same exact-host/employer permission gate to every platform. Workday and iCIMS require the employer-specific tenant/subdomain in the permission record. Automated submission remains disabled.\n\nBefore testing each destination:
1. Review applicable employer/provider terms, candidate instructions, privacy notice, and automation requirements.
2. Record which preparation operations are allowed: opening, visible browser navigation, blank-field autofill, and screening-prompt review. The final Submit action remains user-controlled in all cases.
3. If terms are unclear, request confirmation from the employer/provider.
4. Stop when the page presents CAPTCHA, MFA, bot detection, access denial, HTTP 401/403/429, or an explicit restriction. Do not attempt to bypass it.
5. Record the evidence, review date, application URL, and enabled capability set.

Do not use a real production application unless the user is prepared to complete it manually. Use a test posting or stop before committing an unintended application.

## 3. ATS browser adapter check (Greenhouse, Lever, Ashby, Workday, iCIMS, SmartRecruiters)

For each destination whose terms permit the limited preparation workflow:
1. Sign in to Maxer and open the selected application.
2. Start the assisted browser explicitly and verify employer, role, and URL.
3. Confirm only eligible blank standard contact/location fields are filled from the confirmed profile; existing values remain unchanged.
4. Review visible screening prompts and available choices without reading existing answers or selections.
5. Confirm answer drafts are user-authored/reviewed and manually pasted by the user.
6. Verify final review shows employer, role, visible field labels, standard-field population status, and attachment requirements. Select files directly in the employer browser when needed.
7. Confirm Maxer never activates the employer's final Submit control; submit directly in the employer browser.
8. Stop/disconnect the session and verify browser state is closed, the active profile is re-encrypted, and the temporary browser directory is removed.

## 4. Future nodriver worker acceptance

Do not mark the experimental worker production-accepted until all are tested:
- Headed Chrome launches on the local desktop and remains visible and controllable.
- The isolated worker exposes only documented, authenticated local IPC operations.
- Start, attach/view, pause, resume, stop, crash recovery, timeout, and clean shutdown work.
- Pausing blocks Maxer browser operations while keeping the headed browser open for the user to complete employer verification manually.
- Playwright and Nodriver encrypted profile checkpoints are written periodically; force-termination recovery opens the saved profile and application page for user review without replaying field edits or submission actions.
- A forced-termination test removes the temporary Nodriver profile after checkpointing, restores it from the encrypted database snapshot, and verifies the restored profile bytes.
- Persistent profiles are isolated by connected account/destination, encrypted with the vault key, included in encrypted vault backup, and removed from the temporary profile directory after flush.
- Session lock and disconnect revoke or remove access as designed.
- The worker does not use stealth, fingerprint concealment, proxy-based identity disguise, cookie replay, TLS impersonation, or challenge solvers.
- CAPTCHA, MFA, HTTP 401/403, access-denied, and HTTP 429/rate-limit signals pause automation, display the required manual action, and block resume until a fresh inspection no longer detects the challenge.
- A crash leaves the durable session marked interrupted; recovery is explicit and does not replay form edits or submit an application.
- Profile autofill uses only confirmed facts and preserves existing values.
- The user selects attachments in the employer browser and confirms the selected files in final review.
- Screening/legal answers are user-authored or explicitly selected, encrypted as local drafts, reviewed, and never inferred or submitted without user review.
- Session queues enforce single visible-browser concurrency, quotas, duplicate protection (including unresolved submission state), pause/resume, and durable recovery.

## 5. User-controlled submission acceptance

Test the preparation and final user-action flow independently for each supported employer/platform workflow.

| Check | Required result |
|---|---|
| Preparation | Maxer only performs reviewed opening, blank-field autofill, and screening-prompt review |
| Attachments | User selects each file in the employer browser; Maxer does not programmatically upload files |
| Final review | Employer, role, fields, answer drafts, missing requirements, and reported attachment state are visible |
| Final submission | User alone activates the employer's final Submit control; no Maxer API, browser driver, or worker can do so |
| Outcome record | Maxer records the user's explicit confirmation and labels it user-reported |
| Uncertain outcome | Queue pauses for manual verification and never retries automatically |
| Human verification | User completes normal verification; Maxer does not solve or bypass it |

Employer permission can restrict preparation capabilities, but it never enables Maxer to activate the final Submit control.

## 6. Acceptance record

| Platform / employer | Permission evidence | Allowed operations | Browser test | Submission mode | Date |
|---|---|---|---|---|---|
| Existing local Playwright smoke test | Local static page only | Local browser launch | CI E2E PASS; desktop headed acceptance NOT RUN | No submission | |
| Greenhouse employer | | | NOT REVIEWED | NOT REVIEWED | |
| Lever employer | | | NOT REVIEWED | NOT REVIEWED | |
| Nodriver worker | User-recorded per-employer permission required | Experimental; live headed acceptance NOT RUN | Protocol tests PASS; headed acceptance NOT RUN | Automatic only through approved adapter and explicit per-action confirmation | |

Use PASS only for tested, permitted operations. Use BLOCKED when permission or an access control prevents automation. Use NOT REVIEWED when evidence is missing. Do not promote an adapter based solely on its platform name or public job-feed access.
