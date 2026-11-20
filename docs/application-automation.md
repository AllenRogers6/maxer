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

**Automatic submission is off in the default settings, but can be enabled globally or for an individual board.** Enabling it makes submission eligible for the existing per-application approval process; it does not grant permission from the employer and does not permit unattended or bulk submission. Every application still requires a fresh live-form review, confirmation that screening/legal answers and selected documents are accurate, and separate user approval.

## Automatic resume tailoring

In **Preferences → Application preparation**, enable **Automatically tailor my resume for Auto Apply jobs** to generate a job-specific resume whenever you add a job with Auto Apply. Maxer uses your confirmed profile, creates a draft, and selects it for the application only when you have not already selected a resume. Review the generated document and explicitly confirm it before use. Unsupported qualifications remain unverified; this preference never approves or submits an application.

## Per-application approval

Enabling the capability does not submit anything by itself. Each application still follows this process:

1. Prepare the application and choose the resume, cover letter, and supporting documents.
2. Maxer opens the supported employer page and performs only the enabled preparation operations.
3. The user completes and verifies screening, work-eligibility, demographic, and legal declarations. Maxer must not infer or fabricate these answers.
4. Maxer builds a fresh review of the live employer form, required fields, selected attachments, and the Submit control.
5. The user attests that the application is accurate and separately confirms submission for that specific application.
6. Maxer revalidates the exact host and live review immediately before activating one unambiguous Submit Application control.

Queue creation, preparation approval, a previous application approval, or an enabled employer capability is never consent to submit another application. Maxer does not submit applications unattended or in bulk without an individual confirmation.

## Manual fallback and uncertain outcomes

Submission stays manual when the effective board permission disables it, the exact employer/host record is missing, the form has unreviewed or ambiguous required fields, required documents are missing, limits are reached, or a challenge/restriction is detected.

CAPTCHA, MFA, bot detection, access denial, and rate limits pause automation. Maxer does not bypass them.

After a permitted submission click, Maxer records success only when it detects a supported employer confirmation signal. If the result is unclear, the attempt is marked uncertain, the queue pauses, and the user must verify directly with the employer. Uncertain submissions are never retried automatically.

## Supported browser destinations

The browser adapter registry currently supports Greenhouse, Lever, Ashby, Workday Recruiting, iCIMS, and SmartRecruiters. Support in the registry does not establish permission for a particular employer or operation. Playwright is the default driver; Nodriver remains experimental and is not production-approved.

Employer-permission declarations are entered by the user and are not independently verified. Users must review the destination's applicable requirements before enabling any capability.
