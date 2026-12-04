# Configuration reference

Maxer is designed to run as a local, single-user application. Configuration is read by the process that needs it; the desktop main process, web server, background worker, mailbox authorization helper, and GitHub Actions workflows do not all read the same environment.

Start with [`.env.example`](../.env.example) for development values. Keep the real `.env` file out of version control. Supply secrets through a protected environment or secret manager in production. Do not copy real credentials into issue reports, shell history, screenshots, or documentation.

## Configuration rules

- Only set values for integrations or features you intend to use.
- Keep the same `MAXER_DATA_DIR` and database key across the server and worker processes that operate on one workspace.
- Store credentials outside source control. A blank example value does not mean a provider is enabled.
- Treat job-source permissions and employer application permissions as separate grants.
- Maxer production startup rejects non-loopback host binding, Unix socket listeners, and forwarded proxy-header configuration. It is not a supported hosted or multi-user deployment.
- Do not change a database encryption key for an existing workspace. A mismatched or lost key can make the database unrecoverable.

## Core application settings

| Variable | Purpose | Guidance |
| --- | --- | --- |
| `NODE_ENV` | Selects development or production behavior. | Use `development` for local development and `production` for a production build. |
| `HOST` | Requested server bind address. | Production supports loopback only: `127.0.0.1`, `localhost`, or `::1`. Non-loopback binds are rejected. |
| `PORT` | Local HTTP server port. | The portable production launcher defaults to `4173`; Vite development normally uses its own default port unless configured separately. |
| `MAXER_DATA_DIR` | Workspace data directory override. | Keep it stable and private. Without it, platform defaults are used; see [Backup and restore](backup-restore.md). |
| `COOKIE_SECURE` | Marks session cookies as Secure. | Enable only when the browser reaches Maxer through an HTTPS origin. Plain HTTP loopback development uses `false`. |
| `MAXER_DATABASE_KEY` | 256-bit key for non-Electron production/server database encryption and maintenance. | Required by non-Electron production deployment and database backup/restore commands. Use exactly 64 hexadecimal characters from a secret manager. Electron desktop uses the OS keyring flow instead. Never generate a new key for an existing database. |
| `MAXER_BROWSER_DRIVER` | Selects the browser-assistance driver. | Playwright is the supported default. Nodriver is experimental and not production-approved; see [Application automation](application-automation.md). |
| `MAXER_PYTHON` | Optional Python executable path for the browser-worker integration. | Set only when the Python executable used by the worker is not found through the normal environment. |
| `MAXER_SOURCE_WORKER_CONCURRENCY` | Limits concurrent source-worker jobs. | Keep conservative. Increasing it increases resource use and may increase traffic to external providers. |
| `MAXER_SOURCE_CRAWL_HOST_CONCURRENCY` | Limits concurrent crawl requests to one host. | Do not raise it to bypass provider limits or access restrictions. |
| `MAXER_SOURCE_CRAWL_SPACING_MS` | Delay between source crawl requests. | Preserve the configured delay and any stricter source-specific limits. |
| `MAXER_SOURCE_HTTP_MIN_GAP_MS` | Minimum spacing between source HTTP requests. | This is a global pacing control, not permission to contact a source. |

The server and worker must use the same data directory and compatible encryption configuration. The production start script deliberately refuses non-loopback exposure, proxy-header overrides, and Unix socket configuration.

## AI and career-resource providers

| Variable | Purpose | Guidance |
| --- | --- | --- |
| `MAXER_OPENAI_API_KEY` | Optional server-side fallback for the OpenAI Responses API. | Keep server-side. A key alone does not authorize data transfer; users still consent to each external AI operation. |
| `MAXER_OPENAI_MODEL` | Explicit OpenAI model identifier for the environment-variable fallback. | Set to a model supported by the configured OpenAI account. Maxer does not assume a default model identifier. |

OpenAI-compatible providers can also be connected in **Preferences → AI provider** using a public HTTPS API base URL, model identifier, and API key. Maxer stores the key encrypted with the database encryption key, never returns it to the browser, and keeps per-action consent enabled. The compatible endpoint must support the Chat Completions API and strict JSON-schema responses for structured resume operations.
| `MAXER_TAVILY_API_KEY` | Optional Tavily search integration for career-resource discovery. | Provider limits or charges may apply. |
| `MAXER_BRAVE_SEARCH_API_KEY` | Optional Brave Search integration for career-resource discovery. | Provider limits or charges may apply. |

External AI data controls are documented in [Local AI](local-ai.md) and [Resume and cover-letter workflows](resume-and-cover-letter-workflows.md). Do not place API keys in browser code or plugin manifests.

## Job-source provider credentials

These variables configure optional provider integrations. A source is not automatically authorized merely because credentials are present. Review the provider's terms, source-policy evidence, and Maxer's capability limits in [Source access review](source-access-review.md).

| Variable | Purpose |
| --- | --- |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | Adzuna API credentials; both values are required for the integration. |
| `USAJOBS_API_KEY`, `USAJOBS_USER_AGENT_EMAIL` | USAJOBS API credential and contact email. |
| `MAXER_BLS_CONTACT_EMAIL` | Optional operator contact address for automated Bureau of Labor Statistics requests. |
| `CAREERONESTOP_API_TOKEN`, `CAREERONESTOP_USER_ID` | CareerOneStop API credentials. |
| `JOOBLE_API_KEY` | Jooble API credential. |
| `HIMALAYAS_API_KEY` | Optional Himalayas API bearer key for the US-eligible remote-jobs feed; the feed is available without a key at a lower page limit. |

Keep provider credentials in the server environment. Never place them in a job posting, application page, browser extension storage, or client-side configuration.

## Notifications and email ingestion

### Outbound email notifications

| Variable | Purpose | Guidance |
| --- | --- | --- |
| `MAXER_SMTP_HOST` | SMTP server host. | Optional. |
| `MAXER_SMTP_PORT` | SMTP port. | The documented default is implicit TLS on port `465`; plaintext SMTP and opportunistic STARTTLS are not supported by this configuration. |
| `MAXER_SMTP_USER` | SMTP username. | Required to enable delivery. |
| `MAXER_SMTP_PASSWORD` | SMTP password or provider credential. | Store as a secret. |
| `MAXER_SMTP_FROM` | Sender address. | Optional; the SMTP username may be used when no separate sender is configured. |

### Inbound webhook and legacy import tokens

| Variable | Purpose | Guidance |
| --- | --- | --- |
| `MAXER_EXTERNAL_JOB_IMPORT_TOKEN` | Legacy authenticated external job-import endpoint. | Use a unique high-entropy token and rotate it if exposed. It is not the browser-extension connection token. |
| `MAXER_EMAIL_IMPORT_TOKEN` | Authenticates the legacy email/webhook import path. | Keep private; do not put it in forwarded email content. |
| `MAXER_EMAIL_IMPORT_ALLOWED_SENDERS` | Sender allowlist for inbound email import. | Configure only trusted sender addresses. Messages outside the allowlist are rejected. |

The Chromium extension uses its own revocable, scoped connection tokens; it does not use `MAXER_EXTERNAL_JOB_IMPORT_TOKEN`. See [the extension guide](../browser-extension/README.md).

### Direct IMAP/POP mailbox polling

The direct mailbox worker supports IMAPS and POP3S with implicit TLS. Plaintext mailbox connections and STARTTLS fallback are not supported. Configure either or both protocols.

| Variable | Purpose |
| --- | --- |
| `MAXER_MAILBOX_OAUTH_REDIRECT_PORT` | Local OAuth callback port used by the mailbox authorization helper; the example uses `8765`. |
| `MAXER_ENV_FILE` | Environment file the mailbox authorization helper updates. The example uses `.env`; protect the file and keep it untracked. |
| `MAXER_EMAIL_IMAP_HOST`, `MAXER_EMAIL_IMAP_PORT` | IMAPS server and port; the default port is `993`. |
| `MAXER_EMAIL_IMAP_USER`, `MAXER_EMAIL_IMAP_FOLDER` | Mailbox account and folder; the default folder is `INBOX`. |
| `MAXER_EMAIL_IMAP_PASSWORD` | Optional app password for IMAPS password authentication. |
| `MAXER_EMAIL_IMAP_ACCESS_TOKEN` | Optional short-lived OAuth2 access token for IMAP XOAUTH2. |
| `MAXER_EMAIL_IMAP_OAUTH_REFRESH_TOKEN` | OAuth2 refresh token used to obtain an access token. |
| `MAXER_EMAIL_IMAP_OAUTH_CLIENT_ID`, `MAXER_EMAIL_IMAP_OAUTH_CLIENT_SECRET` | OAuth client identity and optional client secret. Public/native clients using PKCE may not need a client secret. |
| `MAXER_EMAIL_IMAP_OAUTH_TOKEN_URL` | HTTPS token endpoint; the example points to Google's token endpoint. |
| `MAXER_EMAIL_POP3_HOST`, `MAXER_EMAIL_POP3_PORT` | POP3S server and port; the default port is `995`. |
| `MAXER_EMAIL_POP3_USER` | Mailbox account for POP3S. |
| `MAXER_EMAIL_POP3_PASSWORD` | Optional app password for POP3S password authentication. |
| `MAXER_EMAIL_POP3_ACCESS_TOKEN` | Optional short-lived OAuth2 access token for POP3 XOAUTH2. |
| `MAXER_EMAIL_POP3_OAUTH_REFRESH_TOKEN` | OAuth2 refresh token used to obtain a POP3 access token. |
| `MAXER_EMAIL_POP3_OAUTH_CLIENT_ID`, `MAXER_EMAIL_POP3_OAUTH_CLIENT_SECRET` | OAuth client identity and optional client secret. |
| `MAXER_EMAIL_POP3_OAUTH_TOKEN_URL` | HTTPS token endpoint; the example points to Google's token endpoint. |

Register the exact local redirect URI `http://127.0.0.1:8765/oauth/callback` with the OAuth provider when using the example port. The helper supports Google and Microsoft authorization endpoints. Use:

```bash
npm run authorize:mailbox -- --protocol imap --provider google --email you@example.com
```

Change `--protocol` to `pop3` when configuring POP3S, or use `--provider microsoft`. The helper validates OAuth state and PKCE, writes the refresh token to the selected environment file with restrictive permissions, and does not print the token. Restart the worker after changing mailbox configuration. Details and limitations are in [Ingestion operations](ingestion-operations.md).

## Queue partitioning and independent database clusters

Queue partitioning variables are for deliberate multi-process or multi-node operations. They do not turn a normal single-workspace installation into a hosted multi-user service.

| Variable | Purpose | Guidance |
| --- | --- | --- |
| `MAXER_QUEUE_SHARD_INDEX` | Zero-based local queue partition index. | Must be paired with a valid shard count. |
| `MAXER_QUEUE_SHARD_COUNT` | Number of deterministic queue partitions. | Use `1` for the default unpartitioned local worker. |
| `MAXER_CLUSTER_NODE_ID` | Stable identifier for a cluster node. | Unique per node. |
| `MAXER_CLUSTER_NODE_URL` | Node's HTTPS endpoint. | Use HTTPS outside isolated local test environments. |
| `MAXER_CLUSTER_ROLE` | Cluster role. | Use the coordinator or worker role matching the node's intended responsibility. |
| `MAXER_CLUSTER_COORDINATOR_URL` | Coordinator URL used by worker nodes. | Configure only on workers that join the coordinator. |
| `MAXER_CLUSTER_SHARED_SECRET` | Shared cluster authentication secret. | Use the same random secret of at least 32 bytes on every authorized node; keep it in a secret manager. |
| `MAXER_CLUSTER_NODE_CAPACITY` | Advertised node capacity for assignment/rebalance decisions. | Set a conservative positive capacity appropriate to the machine. |

Every independent-database node must have its own approved source configuration and permission evidence. The coordinator does not copy provider credentials or source permissions to workers. Read [Distributed sharding](distributed-sharding.md) before configuring a cluster.

## Authorized live-source verification

The live-source verifier is opt-in and performs bounded, read-only checks only against boards explicitly listed by the operator. Use it only when you have permission to test the selected sources.

| Variable | Purpose |
| --- | --- |
| `MAXER_LIVE_SOURCE_TESTS` | Must be `1` to enable an explicit live verification run. |
| `MAXER_LIVE_SOURCE_BOARDS` | Semicolon-separated `kind=identifier` board specification. |
| `MAXER_LIVE_SOURCE_LIST` | Set to `1` to list the verifier catalog without running checks. |
| `MAXER_LIVE_SOURCE_QUERY` | Search phrase supplied to providers that support a query check. |
| `MAXER_LIVE_SOURCE_LOCATION` | Location supplied to providers that support a location filter. |
| `MAXER_LIVE_SOURCE_REQUIRE_RESULTS` | When enabled, treats a valid empty response as a failed result requirement. |
| `MAXER_LIVE_SOURCE_REPORT_PATH` | Optional local path for the JSON report. |
| `MAXER_LIVE_SOURCE_AUTHORIZED` | Explicit authorization acknowledgement used by the test policy. |
| `MAXER_LIVE_SOURCE_POLICY_EVIDENCE_URL` | HTTPS evidence URL supporting the stated permission basis. |
| `MAXER_LIVE_SOURCE_PERMISSION_BASIS` | Permission basis recorded for the authorized verification. |

A live verifier result is not a source approval and does not enable a provider for scheduled ingestion. Fixture tests are the default. Review [Live source verification](live-source-verification.md) and [Source access review](source-access-review.md) first.

## Optional local reference data and local AI

| Variable | Purpose | Guidance |
| --- | --- | --- |
| `MAXER_LOCAL_MODELS_DIR` | Additional directories to scan for existing local GGUF models and llama.cpp runtime files. | Use `:` between paths on Linux/macOS or `;` on Windows. These directories are scanned for user-supplied GGUF files; the AI Model Setup Wizard can separately install supported catalog models into Maxer's private data directory. |
| `MAXER_GEONAMES_CITIES_FILE` | Path to an optional local GeoNames `cities15000.txt` data file. | Optional offline place-name lookup; it does not provide address geocoding or route calculation. |
| `MAXER_LINUX_KEYRING_BACKEND` | Explicit Electron/Linux keyring backend selection. | Allowed values are `gnome-libsecret`, `kwallet`, `kwallet5`, and `kwallet6`. Leave unset for desktop-environment detection. |
| `MAXER_UPDATE_FEED_URL` | HTTPS Electron update feed for supported packaged desktop distributions. | Optional. Updates remain disabled until enabled in Preferences. Linux uses the package manager, not the Electron auto-updater. |

See [Local AI](local-ai.md), [GeoNames data](../data/GEONAMES.md), [Electron desktop](desktop.md), and [Linux keyring setup](security/linux-keyring-setup.md).

## Web Data Commons employer discovery workflow

The WDC discovery workflow is configured through GitHub Actions repository variables and secrets, not through the normal Maxer `.env` file.

| GitHub setting | Type | Purpose |
| --- | --- | --- |
| `MAXER_WDC_JOBPOSTING_INDEX_URL` | Repository variable | Optional official JobPosting subset index override. |
| `MAXER_WDC_JOBPOSTING_SHARD_URLS` | Repository variable | Optional explicit shard list for the discovery workflow. |
| `MAXER_WDC_IMPORT_URL` | Repository variable | Optional Maxer import endpoint for automatic workflow delivery. |
| `MAXER_WDC_IMPORT_TOKEN` | Repository secret | High-entropy bearer token accepted by the configured import endpoint. Use at least 32 bytes of random entropy and keep the same value on the receiving Maxer server. |

Without import URL and token configuration, the workflow publishes a JSON artifact for owner-reviewed import. Local scanner controls include `MAXER_WDC_MAX_CANDIDATES` and `MAXER_WDC_CHECKPOINT_LINES`; explicit command-line arguments take precedence. Do not expose the import token in workflow logs or artifacts.

See [Ingestion operations](ingestion-operations.md) for the data source, review flow, and limits. Web Data Commons snapshots are historical discovery evidence, not live vacancy feeds.

## Desktop-development-only variables

| Variable | Purpose |
| --- | --- |
| `MAXER_NODE_PATH` | Internal desktop-development/maintenance override for the Node executable. The normal desktop launcher supplies it; most users should not set it manually. |
| `MAXER_DEV_SERVER_URL` | Internal Electron development override for an already-running local server. Use `npm run desktop:dev` for the supported workflow instead of pointing Electron to an arbitrary remote URL. |

These settings do not override the loopback-only server policy.

## Related guides

- [Development setup](development.md)
- [Electron desktop application](desktop.md)
- [Backup and restore](backup-restore.md)
- [Database encryption](security/database-at-rest-encryption.md)
- [Source access review](source-access-review.md)
- [Ingestion operations](ingestion-operations.md)
- [Distributed sharding](distributed-sharding.md)
- [Local AI](local-ai.md)
