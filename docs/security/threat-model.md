# Security threat model

Status: engineering threat model with additional hardening implemented; not an independent audit.

## Security objectives

Maxer is a local-first job-search and application workspace. The security objectives are to protect credentials and workspace data at rest, constrain plugin and employer-controlled browser activity, prevent outbound connections to private networks, isolate local inference from the user's workspace, preserve deletion intent across cluster peers, and keep application submission under explicit user approval.

## Assets

- Credential usernames and passwords in the vault.
- Database records, FTS indexes, WAL and journal data, migration backups, and database encryption keys.
- Persistent browser profiles and reviewed application answers.
- Resume, cover-letter, application, search, and workspace records.
- Local inference model files and runtime executables.
- Plugin source, declared permissions, and plugin-returned data.
- Employer URLs, ATS form content, request metadata, and local diagnostic records.

## Trust boundaries and controls

### Local process and database

The SQLite workspace supports optional SQLCipher encryption through `better-sqlite3-multiple-ciphers`. When enabled in the desktop app, Electron wraps the database key using OS-backed asynchronous safe storage; production server deployments require a deployment-managed 256-bit key. Missing or incorrect keys fail closed. Users can explicitly disable database encryption; the desktop utility checks integrity, checkpoints WAL, retains a verified encrypted recovery copy, and only then re-keys the active database to plaintext. The encryption preference is applied on restart. WAL is enabled, temporary storage is configured for memory, and encrypted migration/backup paths are implemented. Native runtime compatibility, cross-platform migration/restore, and crash-injection tests remain release gates.

The vault continues to encrypt selected credentials and browser data independently. Database encryption does not protect against a compromised Maxer process, another process running as the same OS user, root/administrator access, physical attacks against an unlocked device, or data already decrypted in memory.

### Plugins

Plugin iframes run with `sandbox="allow-scripts"`, without `allow-same-origin`, and with restrictive CSP including `connect-src 'none'`. The host validates the source frame, parses inbound messages through strict schemas, checks method-specific arguments and capability grants, and disables plugins after permission changes until explicit re-enablement.

This is defense in depth, not a separate OS security principal. The iframe and host share a renderer and rely on the renderer's sandbox implementation and host proxy.

### Outbound network and browser

The shared Node HTTPS transport resolves before connecting, rejects non-public ranges, pins the selected IP for TLS while retaining the hostname for SNI/certificate checks, and re-validates redirect destinations.

Playwright browser navigation uses an authenticated loopback CONNECT proxy. The proxy permits only provider/employer-approved HTTPS hosts and restricts connections to HTTPS port 443. With Tor disabled, Maxer resolves each destination locally, rejects mixed private/public DNS answers, and connects directly to the pinned public IP. With explicit user opt-in, Maxer connects only to the user's loopback SOCKS5 listener, uses Tor's RESOLVE extension for remote hostname resolution, rejects non-public returned IP addresses, and then connects to that pinned IP through the same Tor listener. DNS is not resolved locally in Tor mode, and there is no direct-network fallback. Tor is not installed, launched, or reconfigured by Maxer. The same host allowlist, request filter, and application-permission/submission safeguards apply in both modes. Chromium is configured to disable proxy bypass for loopback, QUIC, DNS prefetch, background networking, and non-proxied WebRTC UDP. The browser driver also denies Nodriver in production and fails closed if Tor is requested while Nodriver is selected.

This containment must still be verified with packaged browser integration tests on each target OS. It does not make a compromised browser renderer a separate OS principal and does not block a malicious public server from returning malicious content.

Cluster peers use configured peer URLs with cluster authentication and a dedicated pinned transport. Each hostname is resolved once per process; all returned addresses are checked, then the chosen address is pinned for subsequent requests while TLS hostname verification/SNI remains bound to the configured hostname. Loopback and link-local destinations are rejected in production, metadata and reserved ranges are blocked, and non-standard ports are rejected. RFC1918 and IPv6 unique-local addresses remain supported because private cluster networks are intentional. A DNS change requires a reviewed process restart; operators must still treat peer URL configuration, private network routing, and peer keys as trusted administration boundaries.

### Local inference

On Linux, production inference is launched as a transient systemd service with external IP egress denied, loopback explicitly allowed, strict read-only filesystem policy, hidden home, private temporary storage, private user namespace, restricted `/proc`, no new privileges, empty capability set, and only the runtime directory/model/adapter bind-mounted read-only. The service is started only after a runtime probe accepts the policy.

Production local inference is disabled on macOS and Windows until equivalent OS-level isolation is implemented and tested. Linux support requires a functioning user systemd session and kernel/cgroup support. The development-only unsandboxed override is rejected in production. Model and runtime discovery checks file metadata, GGUF magic bytes, regular-file status, size limits, executable permissions, and SHA-256 when a file is adopted; discovery does not execute candidates. The authenticated AI Model Setup Wizard can download only catalogued model artifacts from pinned Hugging Face revisions and official llama.cpp release assets with published SHA-256 digests. It checks the catalog license allowlist, limits transfer sizes, uses private temporary files and managed directories, rejects incomplete/checksum-invalid payloads, validates GGUF headers, rejects unsafe archive paths and links, and stores a SHA-256 manifest that is rechecked before model launch. Runtime binaries are separately hashed and approved. Custom user-selected executable paths still require explicit checksum approval; the wizard never installs globally or replaces system packages.

### Deletion and federation

Job and source-configuration deletion now write origin-scoped tombstones with a 30-day retention window. Peer payloads include canonical source-identity hashes shared across nodes, and source tombstones remove only the deleted source's mirror association. Workspace erasure publishes source and job tombstones before deleting local records and removes imported mirror tables while preserving the outgoing tombstone ledger. Individual hard deletion refuses federated mirrors and jobs with application history. A rolling upgrade must include all peers; legacy peer mirrors without source-key mappings are removed by job tombstones when the final source is deleted, but cannot be selectively pruned for a source that still has other sources until the mirror has received the new source-key mapping.

### Logs and diagnostics

Diagnostic detail keys and values are filtered to avoid storing form values, document contents, credentials, authorization headers, cookies, tokens, or secrets. Logs may still contain operational metadata such as event types, counts, status codes, and sanitized exception categories.

## Residual risks

- No independent vault/plugin/browser/inference security assessment or penetration test has been completed.
- SQLCipher native packaging, WAL/FTS behavior, migration crash recovery, and key/backup restore compatibility still need release-matrix evidence.
- Playwright egress proxy integration needs packaged-browser tests across supported operating systems.
- Linux systemd inference isolation needs testing on the minimum supported systemd/kernel/cgroup versions. Production local inference remains unavailable on macOS and Windows.
- The large browser-assistance coordinator still contains lifecycle and orchestration logic that should be moved into smaller typed modules; the existing `BrowserSessionManager` alone is not the complete decomposition.
- A 30-day tombstone is a bounded replay-suppression window. Nodes offline longer than the retention period need a new full synchronization before their mirrored data is treated as current.
- The plugin host and browser renderer are not independent OS security principals.

## Required pre-production review

An independent reviewer must assess:
1. Vault key lifecycle, memory handling, backups/restores, rate limiting, KDF parameters, key rotation, and account deletion.
2. SQLCipher native-driver selection, FTS5/WAL/journal behavior, migration/restore fault handling, key loss/recovery, and backup confidentiality.
3. Plugin iframe sandbox, message schema validation, capability downgrade/upgrade behavior, storage isolation, and renderer escape resistance.
4. SSRF coverage across fetch, redirects, browser navigation, DNS resolution, proxy and cluster peer paths.
5. Inference executable/model provenance, OS sandbox policies, loopback exposure, and update behavior.
6. Sensitive-data redaction through application and desktop worker logs.

Record findings, severity, mitigations, and retest evidence before production sign-off.
