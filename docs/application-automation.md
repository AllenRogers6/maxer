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

**Automatic submission is off in the default settings, but can be enabled globally or for an individual board.** The user's one-click **Auto Apply** action is consent for that one application to submit in the same run when the exact board grant, employer-host checks, live-form review, required-field validation, and duplicate/rate limits all pass. This does not grant permission from the employer or override destination terms. Bulk/preparation sessions remain a separate workflow and still require a final per-application approval.

## One-click Auto Apply

Click **Auto Apply** on a job card with a recognized ATS URL or direct public employer-hosted URL. Maxer creates or reuses that application's durable queue item, opens the destination in a restricted browser, and prepares it using saved defaults. A saved login profile and an unlocked credential vault are optional; a fresh isolated browser is used when no saved profile is selected.

- When **Automatically tailor and select a job-specific resume** is enabled, Maxer creates or reuses a current, confirmed tailored version from the confirmed resume profile and selects it for this application. Only facts already in the confirmed profile are used. Otherwise, Maxer selects the source resume attached to the confirmed profile when one exists. It does not require a resume merely because an application tracker was created; the live form determines whether a resume is required.
- Confirmed profile contact details are filled only into supported blank fields when the exact employer has the "autofill" capability. Existing values are not overwritten. If autofill is not permitted or a profile value is unavailable, the corresponding required employer field is left for the user.
- Selected cover letters and supporting documents are attached only when the exact employer has the "attach_documents" capability. Required upload controls that remain empty pause the same queue item.
- The browser can move through up to eight supported form steps when required fields are complete and a single unambiguous Next, Continue, or Review control is present. It never treats a step button as permission to submit.
- Optional fields do not block progress. Required empty/invalid fields, unsupported steps, ambiguous controls, additional fields outside the safe review limit, and human verification challenges pause the queue and explain what needs attention.

The queue item is durable. Complete missing fields in the employer browser and select **Continue Auto Apply** to inspect the current page again and continue the same item. A headless session has no visible window; use **Reopen in visible browser** when a person must enter information, complete verification, or inspect a required response.

Known job-board URLs remain manual-only. For a generic employer career portal, Maxer accepts only the exact saved employer host, checks that its DNS answers are public, and blocks navigation to other hosts. If the imported job source contains no direct employer `apply_url`, save the employer's HTTPS job/application page or the final ATS application URL. A platform or host being recognized does not establish permission for any particular operation.

## Application preparation preferences

In **Preferences → Application preparation**:

- **Automatically tailor and select a job-specific resume** generates and confirms a job-specific document using only your confirmed profile and the saved default resume template. An existing, explicitly selected per-application resume or tailoring is preserved. If disabled, Auto Apply first reuses the last original resume saved for another application when it still exists, then falls back to the source resume associated with your confirmed profile.
- **Run Auto Apply browser sessions headlessly** starts the browser without a visible window. Visible mode is the default. Headless mode does not bypass employer controls; switch to a visible browser whenever user input or verification is required.
- **Browser** selects Playwright-managed Chromium, installed Google Chrome, or installed Microsoft Edge. Chrome and Edge must already be installed for the current user. Maxer uses an isolated application profile, not the user's everyday browser profile. Firefox and WebKit are not supported because the current request interception and submission safeguards depend on Chromium.
- **Route assisted browser traffic through Tor** optionally uses a Tor SOCKS5 service already running on this computer. The default local port is 9050 (Tor Browser commonly uses 9150); Maxer does not install, launch, or reconfigure Tor. When enabled, employer-browser HTTPS connections and hostname resolution go through the local Tor service. If Tor is unavailable, the session fails instead of falling back to the direct network. The normal employer-host allowlist, request filtering, destination permissions, review, and confirmation requirements still apply. Tor routing is supported by the Playwright driver; the experimental Nodriver runtime fails closed when Tor is requested. Background source crawlers do not use this browser Tor setting. Tor may be slower, and some employers block Tor exit nodes. This is a privacy transport, not a way to bypass restrictions or anti-automation controls.
- **Reuse previously reviewed screening answers** allows Maxer to fill an exact matching required question only from an encrypted answer you previously wrote and marked as reviewed. Matching includes the normalized question and available choices. New questions, changed choices, and answers without a reviewed draft are left unanswered.

Maxer never invents screening, work authorization, eligibility, demographic, compensation, or legal-declaration answers. A validated, value-free FormModel and confidence-weighted FillPlan expose proposed profile mappings, supporting evidence, scores, and blockers; the live form and outgoing payload are rescanned before approval. A saved answer is not reused unless the explicit preference is enabled, the exact employer board permits both screening assistance and autofill, and the current question still matches.

## Per-application final review and submission

At the end of preparation, Maxer checks the current employer, role, exact host, required fields, selected documents, and the single unambiguous Submit Application control. The one-click Auto Apply action is the per-application consent when automatic submission is enabled in workspace defaults and the exact employer board inherits or explicitly grants `submit`.

When all live checks pass, Maxer may activate the single reviewed Submit control. Before the click it revalidates the live page, selected documents, required values, exact host, permission grant, and duplicate/rate limits. A click is not a success signal: the attempt remains uncertain until the user verifies the application in the employer account or receipt email and explicitly confirms that verification in Maxer. It does not silently invent screening, eligibility, demographic, or legal answers.

The Playwright payload gate releases only the exact reviewed request after the final approval checks. For the six specialized adapters, a provider-specific validator checks the HTTPS host, exact origin, POST method, supported media type, adapter path pattern, and unmodified raw-body fingerprint. API capture is exploratory: the first request is blocked, the body is fingerprinted, and a separate user attestation is required before the identical request can be released. These validators are covered only by synthetic local request-capture tests, not live employer fixtures or employer-accepted body serializers. Direct API submission remains disabled, and none of the six providers has a live-verified response contract. Success wording, route changes, HTTP 2xx responses, and receipt-shaped text are evidence only; Maxer never upgrades them to a submitted state automatically. JavaScript-driven flows without an exact supported request capture and other unsupported transports require manual submission.

If the effective board permission disables submission, required information is missing, a required sensitive answer needs review, the form is ambiguous, or a challenge/restriction is detected, Maxer pauses the same queue item. Complete only the outstanding item and select Continue Auto Apply; when the board does not permit submission, finish manually on the employer site. An uncertain result is never retried automatically.

The separate **Application Sessions** bulk/preparation workflow retains an explicit final approval for each application.

## Manual fallback and uncertain outcomes

CAPTCHA, MFA, bot detection, access denial, and rate limits pause automation. Maxer does not bypass them. The user can complete an allowed verification step in the genuine visible browser, then continue after the page is checked again.

After a permitted submission click, Maxer always records the automated result as uncertain or possible-success-awaiting-verification. The queue pauses and the user must independently verify the application in the employer account or receipt email, then explicitly select the manual-submission confirmation action. Only that user confirmation resolves the attempt as submitted. Uncertain submissions are never retried automatically.

## Supported browser destinations

The adapter registry recognizes 37 ATS/platform IDs, but recognition is separate from automation support. Greenhouse, Lever, Ashby, Workday Recruiting, iCIMS, and SmartRecruiters have provider-specialized browser integrations. The other registered IDs are recognition-only and may be opened or used to identify a destination, but they do not inherit autofill, document-attachment, screening, or submission capability. A configured employer-hosted page uses the generic-manual adapter: reviewed exact-host mappings can assist contact-field identification and preparation, but it cannot submit. Known job boards remain manual-only. Playwright is the default driver; Nodriver remains experimental and is not production-approved.

Employer-permission declarations are entered by the user and are not independently verified. Users must review the destination's applicable requirements before enabling any capability.


## Adapter configuration, field confidence, and regression coverage

Each employer board can store a versioned mapping profile for its exact source hostname and exact ATS target hostname. The configuration supports relative same-host application path templates, allowlisted Apply labels/selectors, application-form selectors, and exact control-attribute-to-confirmed-profile-field mappings. It rejects host changes, path-prefix lookalikes, traversal, malformed selectors, duplicate control identities, and truth-sensitive labels.

The profile library includes the complete ISO 3166-1 alpha-2 catalog with locale-aware CLDR display names from `Intl.DisplayNames`. Telephone parsing uses extended numbering-plan metadata, separates extensions, and distinguishes possible numbers from valid numbers. Countries without a phone-numbering entry remain available for country selection but are marked as not phone-supported.

The browser scanner produces a Zod-validated FormModel without field values. FillPlan actions require a confidence score of at least 65 using independent ATS schema, control identifier, autocomplete, accessible-name, and specialized-control evidence. Ambiguous controls and duplicate mappings are blocked. Currently-employed checkboxes are handled only when an explicit current-employment label exists and exactly one current work-history entry is confirmed.

`npm run test:ats-hermetic` runs provider HTML golden fixtures and profile/form safety tests without accessing employer sites. The scheduled ATS canary runs this suite and a Stryker mutation pass over the safety-critical adapter, mapping, and field-evidence modules. The canary never contacts employer websites.


## Browser-assistance service boundaries

The session controller owns the active browser lease, process recovery, navigation lifecycle, pause/resume, and runtime dependency wiring. Form scanning and question answering, FormModel/FillPlan construction, profile-field interpretation, custom widget handling, Greenhouse schema lookup, document attachment, form progression, final review, payload capture, and submission evidence assessment live in dedicated services. Workflow services receive a narrow runtime/session interface; they do not own global browser session state. Existing `browser-assistance.ts` exports remain as compatibility facades for routes and queue workers.
