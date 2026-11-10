# Maxer

**A local-first job discovery and application assistant.**

Maxer is designed to help find stable, entry-level full-time or part-time work, compare openings against configurable preferences, and keep applications organized. The first release focuses on reliable job discovery, explainable matching, saved jobs, and application tracking. Resume assistance and browser-assisted application workflows are later phases.

> **Project status:** Documentation foundation created. Application code has not been started.

## Goals

- Find suitable entry-level and low-barrier job opportunities.
- Prefer regular, direct-hire employment by default.
- Show the source, freshness, pay transparency, and match reasons for each listing.
- Avoid duplicates and distinguish unknown information from confirmed facts.
- Track saved jobs, applications, interviews, and follow-ups.
- Keep personal information local and require user approval for external actions.

## Technology stack

| Area | Technology |
|---|---|
| Runtime | Node.js 26 LTS |
| Language | TypeScript |
| Application | SvelteKit + Svelte 5 |
| Styling | Tailwind CSS 4 |
| Server deployment | `@sveltejs/adapter-node` |
| Database | SQLite + `better-sqlite3` |
| ORM and migrations | Drizzle ORM / Drizzle Kit |
| Validation | Zod |
| Package manager | npm |
| Unit/integration testing | Vitest |
| Browser/E2E testing | Playwright |
| Background work | Separate Node worker with persisted SQLite tasks |

The initial deployment is a local application bound to loopback. No Redis, hosted database, or microservice architecture is required for the first release.

## Job data sources

The initial integrations are employer-board connectors:

- **Greenhouse:** public job-board API for a configured employer board token.
- **Lever:** public postings API for a configured employer site.
- **Manual capture:** enter a job's title, employer, location, URL, and available details.

These employer APIs do not provide a universal search of every job opening. Broader aggregator support requires a documented, permitted API/feed and a separate terms/licensing review. Maxer will not bypass site restrictions or scrape prohibited sources.

## Documentation

| File | Purpose |
|---|---|
| [`spec.md`](spec.md) | Product requirements, architecture, data model, milestones, and acceptance criteria |
| [`AGENTS.md`](AGENTS.md) | Instructions and engineering rules for coding agents and contributors |
| [`SECURITY.md`](SECURITY.md) | Threat model, data handling rules, security controls, and review checklist |

Read all three documents before making implementation changes. The specification is the product source of truth; the security policy defines non-negotiable security boundaries.

## Current implementation status

| Phase | Status |
|---|---|
| Documentation foundation | Complete |
| Phase 1 — Search and application tracking | Not started |
| Phase 2 — Resume and document assistance | Planned |
| Phase 3 — Permitted browser assistance | Planned |
| Phase 4 — Expanded sources and operational polish | Planned |

## Development setup

Development commands will be added when the application scaffold is created. Do not install packages or initialize the application based on this README alone; follow the implementation plan in `spec.md` and the required workflow in `AGENTS.md`.

Target environment: Node.js 26 LTS and a current Linux distribution. Dependency versions and compatibility must be checked at bootstrap and committed in `package-lock.json`.

## Privacy and safety

- Local-only by default; no public listener.
- Profile, application, and future resume data remain in a private local data directory.
- No employer passwords are stored.
- No automatic application submission or employer messaging.
- No CAPTCHA, MFA, bot-detection, or access-control bypass.
- Optional AI processing must be explicitly configured and must disclose what personal data leaves the device.

See [`SECURITY.md`](SECURITY.md) for the complete policy.

## Project status

Maxer is at the documentation and design stage. No application features should be considered implemented until they exist in source code and pass their documented tests.
