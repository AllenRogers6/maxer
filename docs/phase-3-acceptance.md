# Phase 3 local acceptance

**Purpose:** Complete the machine- and employer-specific checks that hosted CI cannot perform. Phase 3 code and automated CI checks are complete; do not mark local acceptance complete until the checks below have been run on the target desktop and against permitted application pages.

## 1. Local headed Chromium check

Run from Maxer's project directory in a terminal opened inside your graphical desktop session:

```bash
npm ci
npx playwright install chromium
npm run smoke:browser-assistance
```

A Chromium window titled **Maxer Phase 3 browser check** should appear. It contains only a local static page; it does not contact an employer or load application data. Return to the terminal and enter `y` only after you have visibly confirmed the window. The script then closes Chromium and reports PASS. A launch error, missing window, or non-interactive terminal is a failed check, not a pass.

For Arch/Hyprland, run the command from the normal logged-in graphical session, not a headless SSH shell or a TTY without the desktop environment.

## 2. Check permission before testing an employer

Greenhouse and Lever source-access review covers their public job-posting APIs only. It does **not** establish permission to automate a candidate application form. Permission is not universal across employers just because their application is hosted by Greenhouse or Lever.

For each specific employer page:

1. Open the employer's official careers page and review the applicable candidate terms, acceptable-use rules, privacy notice, and any instructions shown on the application page.
2. Confirm that a user-triggered, visible browser session and limited form assistance are permitted. If the terms are unclear, ask the employer before testing.
3. Do not continue where the employer or provider prohibits automation, or where the page presents a bot/CAPTCHA challenge, MFA step, access-denied response, or warning against automated interaction. Do not attempt to bypass it.
4. Record the employer, application URL, terms or permission source, date reviewed, and result in the checklist at the end of this document.

Do not infer permission from the public Greenhouse Job Board API or Lever Postings API documentation. Do not use a production application as a test if you are not prepared to complete it manually. Never click the employer's Submit button during acceptance testing.

## 3. Greenhouse application smoke test

Use a real, currently available Greenhouse job page only after completing the permission review above. Add/save that job in Maxer so it appears in Applications and its apply URL is a supported Greenhouse URL.

1. Sign in to Maxer and open **Applications**.
2. Select the test application and choose **Open assisted browser**.
3. Confirm that a separate, visible Chromium window opens to the correct employer and role. The assisted context is temporary and isolated; it does not reuse your normal browser cookies or stored logins.
4. If the employer page redirects to an unsupported host or displays an anti-automation challenge, stop and record BLOCKED. Do not broaden the network allowlist or work around the challenge as part of this test.
5. On the employer form, note a blank standard name/contact/location field and a field you have already populated. Choose **Autofill confirmed details** in Maxer. Confirm that only eligible blank standard fields are filled from the confirmed profile and that the pre-populated value remains unchanged.
6. Choose **Review screening questions**. Confirm that Maxer shows visible prompts and choices, but not existing answers or selections. Enter a test draft, edit it, and verify that editing clears its reviewed state. Confirm and copy only a draft you have personally verified; paste it manually into the form if appropriate.
7. Choose **Final application review**. Confirm employer, role, page URL, visible field labels, populated/empty status for supported standard fields, and selected attachment filenames/sizes. Confirm that sensitive/custom answer values and selected answer choices are not displayed.
8. Change a test field or attachment and refresh the final review. Confirm that the new snapshot reflects the page. Verify the review is read-only and that Maxer exposes no submit action.
9. Close the session with **Stop assisted browser** or close its Chromium window. Confirm that Maxer clears the active session and review state.

## 4. Lever application smoke test

Repeat the same checks with a permitted Lever job page. Do not treat a Greenhouse result as evidence that Lever behaves identically. Record any host redirects, blocked resources, form differences, or missing labels. Stop rather than bypassing a restriction or challenge.

## 5. Acceptance record

Record one result per provider. Use **PASS** only when every applicable step was completed without bypassing restrictions. Use **BLOCKED** when terms, a site control, or an unsupported redirect prevents the test. Use **NOT RUN** when no permitted test page is available.

| Check | Result | Employer / evidence | Date |
|---|---|---|---|
| Headed Chromium local check | NOT RUN |  |  |
| Greenhouse terms / permission review | NOT RUN |  |  |
| Greenhouse application smoke test | NOT RUN |  |  |
| Lever terms / permission review | NOT RUN |  |  |
| Lever application smoke test | NOT RUN |  |  |
| No automated submission / challenge bypass | NOT RUN |  |  |

**Phase 3 local acceptance is complete only when** the headed Chromium check passes and each provider intended for use has a documented permission review and a successful smoke test. A provider marked BLOCKED or NOT RUN remains unsupported for live use until permission and compatibility are established.

## 6. Known boundaries

- The assisted browser uses a new temporary context. It does not import cookies or sessions from your everyday browser, and Maxer does not store employer passwords.
- Only Greenhouse and Lever application URLs matching the documented host/path checks are accepted.
- Requests to unapproved hosts are blocked. Some employers may load required application resources from additional domains; do not allow them automatically. Review and test any proposed change separately.
- CAPTCHA, MFA, access controls, bot detection, and employer restrictions are not bypassed.
- The final employer submission remains a direct action by you on the employer page. Maxer does not click or confirm submission.
