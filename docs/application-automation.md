# Application automation

## Default behavior

Application preparation is available without enabling automatic submission. New employer permission records start with these capabilities:

- Open the employer page
- Autofill confirmed, eligible contact fields
- Screening assistance

**Automatic submission is off by default.** The `submit` capability is separate and is not selected automatically. Leave it disabled to keep the final submission manual.

## Enabling automatic submission

Open **Application Sessions → Employer adapter permissions** and create or update a record for the exact employer, ATS platform, and application host.

To enable automatic submission:

1. Confirm that the employer/platform permits the intended application automation for that exact destination.
2. Record the public HTTPS evidence URL and notes describing the permission.
3. Select **Allow automatic submission** and confirm that the cited permission covers it.
4. Save the permission record.

A public job-feed API, an ATS platform name, or permission to open a job listing does not by itself authorize application submission. Permissions are scoped to the exact employer and host. If permission is missing, uncertain, expired, or revoked, keep submission manual.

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

Submission stays manual when the user has not enabled the capability, destination permission is missing, the host does not match, the form has unreviewed or ambiguous required fields, required documents are missing, limits are reached, or a challenge/restriction is detected.

CAPTCHA, MFA, bot detection, access denial, and rate limits pause automation. Maxer does not bypass them.

After a permitted submission click, Maxer records success only when it detects a supported employer confirmation signal. If the result is unclear, the attempt is marked uncertain, the queue pauses, and the user must verify directly with the employer. Uncertain submissions are never retried automatically.

## Supported browser destinations

The browser adapter registry currently supports Greenhouse, Lever, Ashby, Workday Recruiting, iCIMS, and SmartRecruiters. Support in the registry does not establish permission for a particular employer or operation. Playwright is the default driver; Nodriver remains experimental and is not production-approved.

Employer-permission declarations are entered by the user and are not independently verified. Users must review the destination's applicable requirements before enabling any capability.
