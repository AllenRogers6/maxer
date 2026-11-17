# Maxer Job Saver extension

1. Configure `MAXER_EXTERNAL_JOB_IMPORT_TOKEN` on your Maxer server with a random secret containing at least 32 bytes of entropy (for example, `openssl rand -hex 32`).
2. Restart Maxer.
3. In Chrome or Chromium, open `chrome://extensions`, enable Developer mode, and choose **Load unpacked**.
4. Select this `browser-extension` folder.
5. Open a rendered public job page, open the extension popup, enter your Maxer base URL and import token, then click **Capture jobs from page**.

The extension reads only the active tab after an explicit click. It extracts up to 50 Schema.org JobPosting records from JSON-LD or Microdata, including markup inserted after JavaScript rendering. When structured data is missing, it also scans rendered, visible job-card links on common career paths, job URL query parameters, and cards with semantic job identifiers or classes. If no job cards are detected, it saves the active page's title and description metadata as one manual capture.

It does not bypass logins, interact with forms, submit applications, or send tab contents automatically. Remote Maxer endpoints must use HTTPS; plain HTTP is accepted only for loopback development. The token is stored in extension local storage. Remove the extension or clear its storage to erase the local copy.

The endpoint is `POST /api/external/jobs/import/bulk` with a bearer token and a maximum of 50 jobs per request.

## Automatic career-page crawling

The extension now uses a persistent Manifest V3 background worker. Start a crawl on a public HTTPS careers listing; it captures structured and rendered job cards, follows same-origin next-page links and clicks safe, non-form “Load more” controls (up to 20 pages / 500 jobs), and persists visited URLs and progress so the crawl can be resumed. It stops rather than navigating through login walls, CAPTCHA, access challenges, off-origin links, or form submissions. Keep the original tab open while pagination runs.

