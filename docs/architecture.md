# Architecture

Maxer is a local-first SvelteKit application with a separate background worker and optional isolated browser-worker process. The supported production server binds to loopback. The repository is organized as a modular application, not a collection of independently deployed microservices.

## Runtime overview

```text
Browser / Electron renderer / Maxer CLI
                    |
                    v
       SvelteKit routes and UI (src/routes)
          |
          v
Domain services and adapters (src/lib)
          |
    +-----+-------------------+
    |                         |
    v                         v
SQLite database          External providers
Drizzle + migrations     Job feeds, ATS, AI, email
    ^
    |
Background worker (src/lib/server/worker.ts)

Optional browser worker:
Node application <-> authenticated Unix-domain IPC <-> Python worker
```

The diagram is a boundary map, not a deployment topology. The application, database, and worker normally operate on the same device and data directory.

## Main areas

| Path | Responsibility |
| --- | --- |
| `src/routes/` | SvelteKit pages, layouts, and HTTP API route handlers |
| `src/lib/` | Shared UI, typed domain logic, validation, and server services |
| `src/lib/server/` | Persistence, source ingestion, matching, AI, document processing, application workflows, and worker services |
| `src/lib/server/db/` | SQLite connection, schema, and migration orchestration |
| `drizzle/` | Ordered SQL schema migrations |
| `src/lib/server/worker.ts` | Scheduled source ingestion, background jobs, notifications, and maintenance tasks |
| `python/browser_worker.py` | Optional Python browser worker; communicates through a bounded authenticated IPC protocol |
| `desktop/` | Electron main process, preload bridge, headless CLI entry point, and desktop packaging configuration |
| `scripts/maxer-cli-core.mjs` | Authenticated CLI client, resource commands, API route discovery, and shell integration |
| `browser-extension/` | Chromium extension source and setup instructions |
| `e2e/` | Playwright browser tests and fixtures |
| `scripts/` | Operational, verification, backup/restore, and build-preparation scripts |
| `docs/` | Maintained product, development, and operator guides |

Tests generally live beside the implementation as `*.test.ts` files. Playwright end-to-end tests are under `e2e/`; Python worker tests are under `python/tests/`; desktop process tests are under `desktop/`.

## Request and service boundaries

- Route handlers authenticate the local owner, validate request data, call domain services, and map expected failures to safe HTTP responses.
- Domain services own reusable business rules. Keep external-provider parsing, matching, document generation, and application decisions out of page components and route handlers.
- Source adapters normalize provider responses into a shared model. Provider-specific behavior belongs in typed adapters, not in general search code.
- The worker owns recurring and durable background tasks. Do not hold an HTTP request open for a long-running crawl, import, or maintenance task.
- Do not keep a SQLite transaction open while waiting for a network request, browser action, or model response.
- External payloads, job descriptions, uploaded files, plugin archives, and model output are untrusted input.

## Data and permission boundaries

- Workspace data is stored locally under the configured Maxer data directory, outside the repository and web root.
- SQLite persistence uses the project's encrypted database driver and Drizzle migrations. The credential vault and encrypted browser profiles are separate sensitive-data areas; do not assume database encryption makes every in-memory, exported, or copied value safe.
- A permission to read job listings is not permission to sign into an employer site, fill forms, attach documents, answer screening questions, or submit applications.
- Application actions are bound to the exact employer/host and current application. Submission requires a fresh review/approval flow; uncertain outcomes must not be retried automatically.
- AI provider access is task-specific and consented. Keep the data sent to a provider limited to the operation's disclosed inputs.
- Plugin code runs in an iframe with a permission-checked host bridge. This is defense in depth, not a hard security boundary or complete network-egress sandbox.

See [SECURITY.md](../SECURITY.md), the [security threat model](security/threat-model.md), and [source access review](source-access-review.md) for the mandatory controls and residual risks.

## Change-impact guide

| Change | Inspect and update |
| --- | --- |
| API or UI behavior | Route/component, domain service, tests, and feature guide |
| New provider | Typed adapter, source policy, fixtures/tests, live-verification catalog, source documentation |
| Application automation | Adapter contracts, exact-host policy, consent/review flow, tests, security docs |
| Schema change | New SQL migration, migration registration, upgrade/fresh-database tests, export/backup compatibility |
| AI data flow | Provider boundary, task permissions, consent UX, data-minimization tests, privacy/security docs |
| Plugin capability | Manifest/SDK validation, permission bridge, sandbox tests, threat model, plugin guide |
| Application form analysis | Junkie capture/classification/policy modules, browser-assistance integration tests, and [Junkie internals](../src/lib/server/junkie/README.md) |
| Browser worker | Node IPC contract, Python implementation, protocol tests, lifecycle/packaging checks |
| Desktop behavior | Main/preload boundary, platform-specific key handling, desktop tests and packaging docs |

Do not introduce remote access, hosted multi-user behavior, background cloud sync, or a new data-export path without a separate design and security review.
