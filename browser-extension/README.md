# Maxer Job Saver extension

1. Configure `MAXER_EXTERNAL_JOB_IMPORT_TOKEN` on your Maxer server. Use a random secret with at least 32 bytes of entropy (for example, `openssl rand -hex 32`).
2. Restart Maxer.
3. In Chrome or Chromium, open `chrome://extensions`, enable Developer mode, and choose **Load unpacked**.
4. Select this `browser-extension` folder.
5. Open the extension popup, enter your Maxer base URL and the import token, then click **Save active job** on a job-posting page.

The extension reads only the active tab after an explicit click. It prefers Schema.org JobPosting JSON-LD; otherwise it submits the page title and description metadata. It does not bypass a login, interact with forms, submit applications, or send tab contents automatically. It stores the token in the extension's local storage. Remove the extension or clear its storage to erase the local copy.

The server endpoint is `POST /api/external/jobs/import` with a bearer token. It accepts only HTTPS URLs and bounded metadata.
