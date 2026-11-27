# Maxer browser extension

The Chromium Manifest V3 extension connects to a local Maxer workspace through a revocable, permission-scoped connection. It is a user-triggered companion for saving jobs, reading permitted activity, filling eligible blank profile fields, and creating resume drafts. It does not use the legacy server-wide `MAXER_EXTERNAL_JOB_IMPORT_TOKEN`.

## Requirements and compatibility

- A running Maxer workspace on the same computer.
- Google Chrome or a compatible Chromium browser with Manifest V3 extension support.
- A local Maxer URL. This build accepts loopback hosts only: `localhost`, `127.0.0.1`, or `::1`. Remote-hosted workspaces are not supported by the current server guard.

The usual URLs are `http://127.0.0.1:5173` for Vite development and `http://127.0.0.1:4173` for the portable production launcher. Use the exact origin and port shown by your running Maxer process.

## Install and connect

1. Start Maxer and sign in to your local workspace.
2. Open **Browser extension** from the command palette or navigate to `/extension`.
3. Create a connection. Select only the scopes you need:
   - **Read saved jobs and applications** for activity in the popup.
   - **Save jobs to Maxer** for saving current jobs and career-page results.
   - **Read confirmed profile** for user-triggered profile autofill.
   - **Create tailored resume drafts** to create a draft from a saved job.
   - **Record jobs as applied** to update the local application tracker.
4. Copy the generated token. It is shown only once; Maxer stores its SHA-256 hash. Treat the token like a password.
5. In Chrome or Chromium, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select this `browser-extension` directory from the repository.
6. Open the extension popup, enter the local Maxer origin and connection token, then select **Connect to Maxer**. Approve the requested host permission for that exact local origin.
7. Confirm that the popup shows the expected connection name and enabled actions.

The extension stores the selected Maxer origin and connection token in the browser extension's local storage. It reconnects when the popup opens. Reconnect after changing the workspace URL, clearing extension storage, revoking the host permission, or replacing the token.

After updating the repository, open `chrome://extensions` and reload the unpacked extension to load the changed files.

## Available actions

- **Save current job** captures the active public HTTPS job page and saves it to Maxer with the `saved` disposition.
- **Fill blank fields** reads only confirmed profile fields allowed by the connection and fills recognized, visible, empty contact/profile fields on the active page. Existing values are not overwritten.
- **Create tailored resume** saves the current job if needed and creates a standard tailored resume draft for review.
- **Mark as applied** creates or updates the Maxer application record and marks the job as applied in the local tracker. It does not submit the employer application.
- **Career page capture** scans a public listing page, waits for client-rendered content to settle, follows supported pagination on the original site, and imports HTTPS job links in bounded batches. It is limited to the original page origin, at most 20 pages and 500 discovered jobs per run. Keep the original tab open while the capture runs.
- **Refresh activity** reads recent jobs and application activity when the connection has the corresponding read permission.

## Safety and data handling

Every action begins with an explicit user action. The extension does not run an unattended job-board crawl.

Autofill skips passwords, security/identity fields, screening questions, file inputs, non-empty fields, and form-submission controls. It does not attach documents or submit forms. The extension never receives resume files, vault credentials, account passwords, browser cookies, or application-submission permission.

Connection scopes are selected when the connection is created and can be revoked in Maxer's **Browser extension** settings. Tokens are stored in the browser extension's local storage, so protect the browser profile and revoke the connection if the device or extension is no longer trusted. Revoking the connection invalidates its token at the Maxer API.

The extension only extracts the active tab after a user action. It does not bypass logins, CAPTCHAs, access challenges, or employer restrictions. Career-page capture is limited to public HTTPS pages and the original public origin; discovered links may point to a separate ATS, but the extension does not crawl that ATS site.

## Troubleshooting

- **Cannot connect:** confirm Maxer is running, the origin and port are correct, and the connection token has not been revoked.
- **Host permission is missing:** use **Connect to Maxer** again and grant access to the exact local origin.
- **Chrome blocks local access:** allow **Loopback Network Access** for the extension in Chrome site settings when that browser permission is shown, then reconnect.
- **Actions are disabled:** check the scopes granted to the connection in Maxer's Browser extension settings.
- **Career capture stops early:** pages with access challenges, sign-in requirements, unsupported pagination, origin changes, or configured capture limits are not followed. Use the employer site manually when the page cannot be safely captured.

For implementation or documentation changes, follow the repository [contribution guide](../CONTRIBUTING.md). Security concerns must be reported privately as described in [SECURITY.md](../SECURITY.md).
