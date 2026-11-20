# Application automation

## Workspace-wide employer permission defaults

Application capabilities are controlled in **Settings → Preferences → Employer board permission defaults**. These settings define the defaults for every employer board that inherits workspace permissions:

- Open employer pages
- Autofill confirmed, eligible contact fields
- Attach selected resumes and documents
- Provide screening assistance
- Allow automatic submission

Existing employer boards inherit the current defaults after migration. Newly added boards inherit them automatically, including boards discovered while preparing an application. Saving new defaults updates only boards still using inheritance. A user can edit any employer board in **Application Sessions → Employer adapter permissions**, disable inheritance, and choose a board-specific capability set. Board-specific overrides remain unchanged when workspace defaults are updated; a board can return to inheritance at any time.

These are the Maxer user's permissions for the application, not employer-issued authorization and not an override for destination terms or restrictions. Each record is still matched against the exact employer name, supported ATS platform, and application host. Use automation only where the actual destination permits it. Stop on CAPTCHA, MFA, 401/403, 429, access denied, or explicit restrictions.

**Automatic submission is off in the default settings, but can be enabled globally or for an individual board.** Enabling it makes submission eligible for the existing per-application approval process; it does not grant permission from the employer and does not permit unattended or bulk submission. Every application still requires a fresh live-form review, an attestation that all required responses and documents are accurate, and a separate confirmation for that specific application.

## One-click Auto Apply

Click **Auto apply** on a supported job card. Maxer creates or reuses that application's durable queue item, opens the exact employer application page, and prepares it using the applicable permissions and saved defaults.

- When **Automatically tailor and select a job-specific resume** is enabled, Maxer creates or reuses a current, confirmed tailored version from the confirmed resume profile and selects it for this application. Only facts already in the confirmed profile are used. Otherwise, Maxer selects the source resume attached to the confirmed profile when one exists. It does not require a resume merely because an application tracker was created; the live form determines whether a resume is required.
- Confirmed profile contact details are filled only into supported blank fields when the exact employer has the "autofill" capability. Existing values are not overwritten. If autofill is not permitted or a profile value is unavailable, the corresponding required employer field is left for the user.
- Selected cover letters and supporting documents are attached only when the exact employer has the "attach_documents" capability. Required upload controls that remain empty pause the same queue item.
- The browser can move through up to eight supported form steps when required fields are complete and a single unambiguous Next, Continue, or Review control is present. It never treats a step button as permission to submit.
- Optional fields do not block progress. Required empty/invalid fields, unsupported steps, ambiguous controls, additional fields outside the safe review limit, and human verification challenges pause the queue and explain what needs attention.

The queue item is durable. Complete missing fields in the employer browser and select **Continue Auto Apply** to inspect the current page again and continue the same item. A headless session has no visible window; use **Reopen in visible browser** when a person must enter information, complete verification, or inspect a required response.

Unsupported ATS pages remain a manual workflow. A platform being recognized does not establish permission for a particular employer, page, or operation.

## Application preparation preferences

In **Preferences → Application preparation**:

- **Automatically tailor and select a job-specific resume** generates and confirms a job-specific document using only your confirmed profile. If disabled, Auto Apply uses the source resume associated with your confirmed profile when available.
- **Run Auto Apply browser sessions headlessly** starts the browser without a visible window. Visible mode is the default. Headless mode does not bypass employer controls; switch to a visible browser whenever user input or verification is required.
- **Reuse previously reviewed screening answers** allows Maxer to fill an exact matching required question only from an encrypted answer you previously wrote and marked as reviewed. Matching includes the normalized question and available choices. New questions, changed choices, and answers without a reviewed draft are left unanswered.

Maxer never invents screening, work authorization, eligibility, demographic, compensation, or legal-declaration answers. A saved answer is not reused unless the explicit preference is enabled, the exact employer board permits both screening assistance and autofill, and the current question still matches.

## Per-application final review and submission

Completing the form does not by itself submit the application. When Auto Apply reaches the final form step, Maxer checks the current employer, role, exact host, required fields, selected documents, and the single unambiguous Submit Application control.

If the exact employer/host record has the "submit" capability and all checks pass, the application becomes ready for final review in **Application Sessions**. Inspect the employer form, confirm every required response—including any previously reviewed answer Maxer reused—and the selected documents, then separately confirm submission for that one application. Maxer revalidates the live form and host immediately before activating the Submit control.

If the effective board permission disables submission, the host record is missing or unapproved, required information is still missing, the form is ambiguous, or a challenge/restriction is detected, finish manually on the employer site instead. Queue creation, preference settings, a previous approval, and preparation completion never authorize another application's submission.

## Manual fallback and uncertain outcomes

CAPTCHA, MFA, bot detection, access denial, and rate limits pause automation. Maxer does not bypass them. The user can complete an allowed verification step in the genuine visible browser, then continue after the page is checked again.

After a permitted submission click, Maxer records success only when it detects a supported employer confirmation signal. If the result is unclear, the attempt is marked uncertain, the queue pauses, and the user must verify directly with the employer. Uncertain submissions are never retried automatically.

## Supported browser destinations

The browser adapter registry currently supports Greenhouse, Lever, Ashby, Workday Recruiting, iCIMS, and SmartRecruiters. Support in the registry does not establish permission for a particular employer or operation. Playwright is the default driver; Nodriver remains experimental and is not production-approved.

Employer-permission declarations are entered by the user and are not independently verified. Users must review the destination's applicable requirements before enabling any capability.
