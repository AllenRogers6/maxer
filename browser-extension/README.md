# Maxer browser extension

The extension connects to your own Maxer workspace using a revocable, permission-scoped connection. It does not use the legacy server-wide `MAXER_EXTERNAL_JOB_IMPORT_TOKEN`.

## Connect

1. Sign in to Maxer and open **Browser extension** from the command palette (or navigate to `/extension`).
2. Create a connection. Keep **Read saved jobs and applications** and **Save jobs to Maxer** enabled for the core job workflow. Enable **Read confirmed profile** for autofill, **Create tailored resume drafts** for tailoring, and **Record jobs as applied** to update your application tracker.
3. Copy the generated token. It is shown only once; Maxer stores its SHA-256 hash and allows the connection to be revoked at any time.
4. In Chrome or Chromium, open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select this `browser-extension` folder.
5. Open the extension popup, enter your Maxer base URL and connection token, then select **Connect to Maxer**.

The extension requests host access only for the local Maxer origin you enter. This Maxer build accepts `localhost`, `127.0.0.1`, and `::1` hosts; remote-hosted workspaces are not supported by its current loopback-only server guard. The Maxer URL, connection token, and granted host permission are retained by the extension, so it reconnects automatically whenever the popup opens. Click **Connect to Maxer** again only if you change the workspace URL, revoke the extension's host permission, clear extension storage, or revoke and replace the token in Maxer.

## Actions

- **Save current job** captures the active public HTTPS job page and saves it to Maxer with the `saved` disposition.
- **Fill blank fields** reads only the confirmed profile fields you authorized and fills visible, empty, recognized contact/profile fields on the active page. Existing field values are never overwritten.
- **Create tailored resume** saves the current job if needed and creates a standard tailored resume draft in Maxer for review.
- **Mark as applied** creates or updates the Maxer application record and changes the job disposition to applied. It does not submit the employer application.
- **Career page capture** scans the current listing page before navigating, waits for client-rendered listings to settle, follows pagination only on the original site, and imports HTTPS job links even when the employer sends applicants to a separate ATS domain. Imports are sent to Maxer in bounded batches, and the popup reports how many jobs were found and saved. Keep the original tab open while pagination runs.

The popup can also display recent jobs and application activity from Maxer when the connection has read permission.

## Safety and privacy

Every action begins with an explicit click. Autofill skips passwords, security/identity fields, screening questions, file inputs, non-empty fields, and form submission controls. It does not attach documents or submit forms. The extension never receives resume files, vault credentials, account passwords, browser cookies, or application submission permissions.

Connection scopes are individually selected at creation and can be revoked under Maxer's Browser extension settings. Tokens are stored in the browser extension's local storage; protect your browser profile and revoke the connection if the extension or device is no longer trusted.

The extension only extracts the active tab after a user action. It does not bypass logins, CAPTCHAs, access challenges, or employer restrictions. Career-page crawling is bounded to the original public HTTPS origin.
