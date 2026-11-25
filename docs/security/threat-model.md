# Security threat model

Status: engineering threat model, not an independent audit.

## Security objectives

Maxer is a local-first job-search and application workspace. The primary objectives are to keep credentials and saved browser sessions confidential at rest, prevent a plugin or employer-controlled page from obtaining unrelated workspace capabilities, avoid sending outbound HTTP requests to private networks, preserve workspace data across migrations, and keep application submission under explicit user approval.

## Assets

- Credential usernames and passwords in the vault.
- Persistent browser profiles and reviewed application answers encrypted by the vault data key.
- Resume, cover-letter, application, search, and workspace records in SQLite.
- Local inference model files and the `llama-server` executable.
- Plugin source, declared permissions, and data returned through plugin capabilities.
- Employer URLs, ATS form content, request metadata, and local diagnostic records.
- Migration snapshots and exported database/vault backups.

## Trust boundaries and controls

### Local process and filesystem

The main Maxer process runs as the logged-in OS user. SQLite WAL mode, a 5-second busy timeout, private data-directory permissions, migration snapshots, copy-based migration rehearsals, and full integrity checks protect against routine corruption and migration failure. These controls do not protect against malware or another process already running as the same user, root/administrator access, malicious filesystem drivers, or physical attacks against an unlocked device.

The vault uses AES-256-GCM envelopes with a random data key. The data key is wrapped separately by the master password and recovery key. Unlock attempts are limited, inactivity locking is configurable, scrypt parameters are versioned in the database, and explicit data-key rotation re-encrypts vault credentials, browser profiles, and saved application answers in one transaction. Rotation and password recovery depend on protecting both the device and recovery key.

The rest of the workspace database is not encrypted by the vault. Full-disk encryption remains recommended. Migration backups are local SQLite snapshots with restrictive filesystem permissions; they are not independently encrypted.

### Plugins

Plugin iframes run with `sandbox="allow-scripts"`, without `allow-same-origin`, and with a restrictive CSP including `connect-src 'none'`. The host validates the source frame and parses every inbound message through a strict Zod discriminated-union schema before checking method-specific arguments and the plugin's current capability grants. Updating capabilities disables an enabled plugin until it is explicitly re-enabled.

This is defense in depth, not a separate security principal. The iframe and host share a browser renderer and rely on the renderer's sandbox implementation and the host proxy. Do not expose secrets or unrestricted filesystem, network, shell, or submission APIs as plugin capabilities.

### Outbound network

The shared public HTTPS transport resolves DNS before connection, rejects non-public address ranges, pins the selected IP for the TLS connection while preserving the hostname for SNI and certificate checks, and manually validates each redirect destination before resolving and pinning the next hop. It is wired into public source ingestion, model/runtime metadata and verified downloads, model-discovery/search APIs, OpenAI document assistance, BLS and World Bank data, exchange-rate data, Greenhouse schema lookup, Workable's two documented feed hosts, O*NET downloads, and mailbox OAuth token refresh.

Loopback search/inference calls intentionally use ordinary local HTTP. Cluster traffic targets configured peer URLs and uses cluster authentication; it is not routed through the public-only transport because clusters may use private networks. Those configured peer URLs still require careful operator trust and separate DNS-rebinding review. Fixed build-time font/data downloads use pinned source URLs and publisher/file checksums, but are not part of the runtime transport module.

This does not cover every possible egress path. Browser-driven navigation and employer-controlled form requests use Chromium's own network stack and are not IP-pinned by this Node transport. A hostile employer page could still attempt network requests through its browser context; browser-process network containment and per-hop DNS enforcement require separate work. DNS pinning also cannot protect against a compromised trusted public service or a malicious response from an otherwise valid public server.

### Local inference

Managed models and llama.cpp release archives are checked against publisher-provided SHA-256 values before installation. A custom `llama-server` executable requires a user-supplied SHA-256 that matches the file when settings are saved and is checked again immediately before execution. Custom GGUF model files require an explicit user-approved SHA-256, checked when settings are saved and again immediately before launch.

On Linux, inference is launched in a user systemd scope with external IP traffic denied, loopback explicitly allowed, `NoNewPrivileges=yes`, and restricted address families. Startup fails closed unless systemd IP filtering is available or the operator explicitly sets `MAXER_LOCAL_AI_ALLOW_UNSANDBOXED=1`. This contains network egress, but the runtime still has the same filesystem and user permissions as Maxer; it is not a complete process sandbox. macOS and Windows currently run the child with the same OS user permissions and do not receive equivalent OS-level isolation. The loopback API uses a per-process key. Do not use untrusted custom binaries.

### Logs and diagnostics

Diagnostic detail keys and values are filtered to avoid storing field values, document contents, credentials, authorization headers, cookies, tokens, or secrets. Regression tests cover representative resume, form-answer, and cover-letter fields. Logs may still contain operational metadata such as event types, counts, status codes, and sanitized exception categories.

## Residual risks

- No independent security assessment or penetration test has been completed.
- SQLCipher-style full-database encryption is not implemented. WAL, shared-memory, FTS, snapshots, and ordinary database backups are therefore outside vault encryption.
- Local inference is not filesystem-isolated from the Maxer user. Linux egress is blocked by a systemd scope, while macOS and Windows lack equivalent OS-level restrictions.
- Browser-driven employer navigation is not routed through the pinned HTTPS transport.
- Nodriver navigation and main-document/XHR/fetch response events are forwarded over the private authenticated worker channel; event-driven checks are debounced, while lease-heartbeat checks remain as a fallback.
- `SessionManager` now owns the active and in-flight browser session state, but the 59 KB browser-assistance orchestrator has not yet been decomposed into separate session, verification, profile, question, submit, upload, and navigation modules.
- Nodes calculate weighted rendezvous ownership locally from coordinator-published source membership and health/capacity snapshots; the coordinator still owns assignment generations and lease conflict arbitration. Origin-scoped 30-day job tombstones propagate workspace-erasure removals for source/feed-backed postings; separate individual hard-delete and source-configuration tombstones are not implemented.
- Capability changes require an explicit confirmation prompt and disable the plugin; the owner must explicitly re-enable it after reviewing the updated grants. A dedicated capability-diff review screen is not implemented.
- The new local ATS browser fixture covers one composite react-select/phone/file-upload flow and HAR replay; it is not exhaustive coverage for every commercial ATS widget or workflow.

## Required pre-production review

Do not describe the vault or plugin system as production-audited. Before production use, an independent reviewer should assess:

1. Vault key lifecycle, memory handling, backup/restore, rate limiting, KDF parameters, key rotation, and account-deletion paths.
2. Plugin iframe sandbox, message schema validation, capability downgrade/upgrade behavior, storage isolation, and renderer escape resistance.
3. SSRF coverage across every fetch, redirect, browser navigation, DNS resolution, and proxy path.
4. Local inference executable/model provenance, process isolation, loopback exposure, and update behavior.
5. Migration rehearsal, backup confidentiality, and restore behavior under interruption.
6. Sensitive-data redaction through both application and desktop worker logs.

Record findings, severity, mitigations, and retest evidence before removing this gate.
