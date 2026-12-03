# Email, calendar, networking, and provider integrations

## Mailbox integration

Maxer can ingest job alerts and detect application-related email through the existing local mailbox worker. The integration center shows whether an IMAP or POP3 mailbox is configured and allows a manual sync. Google/Gmail and Microsoft/Outlook authorization uses the existing OAuth 2.0 PKCE CLI flow:

```sh
npm run authorize:mailbox -- --protocol imap --provider google --email you@example.com
```

Use `pop3` or `microsoft` for the matching alternatives. Register a native/desktop OAuth client with the provider and set the corresponding `MAXER_EMAIL_IMAP_OAUTH_CLIENT_ID` or `MAXER_EMAIL_POP3_OAUTH_CLIENT_ID` in the ignored local `.env` file first. The authorization command opens the provider consent page, obtains a refresh token, and writes mailbox settings locally. The client secret is optional for a public native client. Maxer does not use this connection to send email or delete messages.

Review [mailbox ingestion operations](./ingestion-operations.md) and configure the sender allowlist before enabling automatic ingestion. Mailbox credentials and tokens are sensitive local configuration: never commit them, include them in diagnostics, or paste them into support requests.

## Calendar subscription

The Integrations page can create a private iCalendar subscription for the current workspace. It includes upcoming interviews, application follow-ups, networking contact follow-ups, learning tasks, and planner events. Contact email addresses, phone numbers, and private notes are not copied into calendar events. Subscribe to the generated URL from an iCalendar client that can reach the running Maxer server. Same-device clients can use a local Maxer address. Google Calendar and Outlook cloud subscriptions require a stable, publicly reachable HTTPS address; they cannot fetch a localhost URL.

The subscription URL is a bearer credential. Maxer stores only its SHA-256 hash and shows the raw URL only once. Anyone who obtains the URL can read the feed. Treat it like a password. Revoke it from Integrations to invalidate existing links; creating another URL rotates the previous token. Calendar feed tokens are intentionally omitted from workspace exports. For a local-only installation or a one-time import, use the existing Coming Up `.ics` download. The subscription is read-only and does not write events into Google or Microsoft accounts.

## Networking tracker

The Networking page stores professional contacts and interaction history in the current workspace. Records are owner-scoped and included in workspace export and deletion. Interaction records may reference one of the owner's applications. Contact URLs accept only HTTPS LinkedIn profile, company, and school paths. The tracker does not automatically message contacts, scrape profiles, or send follow-up emails.

## Job provider adapters

The Job Sources page exposes supported providers through a typed adapter registry. The Integrations page lists adapters, endpoint hosts, provider documentation, and whether each source is configured or enabled. Provider support does not imply that every employer board is public or that a source is enabled by default. Some tenant-specific connectors require documented permission review before activation.

### Application platform capability levels

Application destination recognition and automation maturity are separate. A known provider label does not mean that every employer board has a verified form workflow or permission to submit.

| Level | Meaning |
|---|---|
| **Supported** | A provider-specific adapter exists for Greenhouse, Lever, Ashby, Workday, iCIMS, or SmartRecruiters. The exact employer host and requested operations still require their existing permission checks. |
| **Limited** | A generic employer-hosted workflow can assist with supported same-host form interactions, but this adapter does not support automatic submission. |
| **Manual** | Maxer recognizes the provider and can identify the destination, but no specialized assisted-application workflow is available. The user completes the employer form. |
| **Unavailable** | No registered application adapter matches the destination. Use the employer website directly. |

These labels describe adapter capability, not a guarantee that a particular job URL is usable. Destination validation, connected-account selection, employer authorization, required-field review, and the exact captured submission payload are separate gates. Even a **Supported** adapter cannot submit without the existing explicit user and employer approvals. Unknown or unsupported transports remain manual-only.

### Remotive public remote-jobs API

Remotive is an optional, user-added source. Its public API is delayed by approximately 24 hours and recommends no more than four requests per day. Maxer caches responses for six hours, limits the response size, retains each original Remotive listing URL, and visibly identifies Remotive as the source.

Remotive's terms require a direct link to the Remotive listing and attribution. They also prohibit submitting Remotive listings to third-party job aggregators such as Google Jobs, LinkedIn Jobs, Jooble, and Neuvoo. Remotive listings are therefore excluded from plugin-readable job data and Maxer's multi-node source federation. They are only displayed in the local job-search workspace and must not be republished, re-syndicated, placed behind an email/signup wall, or included in external job feeds.

Review the [official Remotive API terms and documentation](https://github.com/remotive-com/remote-jobs-api) before enabling the source. Its public API is not a real-time feed; verify current availability and eligibility on the linked Remotive listing before applying.
