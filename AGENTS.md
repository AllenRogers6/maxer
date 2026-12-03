# Contributor and agent instructions

These instructions apply to human contributors and automated coding agents working in this repository.

## Read the relevant guidance

Start with:

1. [README.md](README.md) for the product overview and local quick start.
2. [CONTRIBUTING.md](CONTRIBUTING.md) for development workflow, quality gates, and pull-request expectations.
3. [docs/architecture.md](docs/architecture.md) for module boundaries and runtime responsibilities.
4. [SECURITY.md](SECURITY.md) and [docs/security/threat-model.md](docs/security/threat-model.md) when handling security-sensitive code.

Read the feature-specific guide from [docs/README.md](docs/README.md) when changing that area. Current implementation and tests define actual behavior. Documentation describes intended constraints; when it conflicts with code, flag the conflict and update the relevant source and documentation rather than treating an old roadmap as implemented.

## Available agent skills

- Use .agents/skills/impeccable/SKILL.md for UI critique, accessibility, responsiveness, and UX hardening.
- Use .agents/skills/improve-codebase-architecture/SKILL.md for evidence-backed module deepening and architecture reports.
- Its required vocabulary dependency is .agents/skills/codebase-design/SKILL.md; its follow-up workflows use .agents/skills/grilling/SKILL.md and .agents/skills/domain-modeling/SKILL.md.
- Use .agents/skills/thermo-nuclear-code-quality-review/SKILL.md for strict structural and maintainability audits.
- Read .agents/skills/README.md for provenance, licensing, and scope.

## Product boundaries

Maxer is a local-first job discovery, career planning, document preparation, and application-management workspace. The supported production server is loopback-only; do not introduce remote hosting or multi-user assumptions without a separately reviewed design.

Do not describe a planned, experimental, fixture-only, or recognized-but-unsupported capability as production-ready. Recognition of an employer or ATS does not imply a tested workflow or authorization.

## Architecture and stack

- Node.js 26.13.0 (see `.nvmrc`) and npm 10.8.0 or newer.
- SvelteKit, Svelte 5, TypeScript strict mode, Tailwind CSS 4.
- SQLite through `better-sqlite3-multiple-ciphers`, Drizzle ORM, and reviewed SQL migrations.
- Zod for boundary validation; Vitest and Playwright for tests.
- Playwright is the default browser driver. The optional Nodriver worker remains experimental and must not be represented as production-approved.
- Keep the application modular. Use typed provider adapters and dedicated services rather than provider-specific logic in route handlers.
- Keep durable scheduled/background work in `src/lib/server/worker.ts`. The optional Python browser worker communicates over its narrow authenticated IPC protocol.
- Keep runtime data outside the repository and web root.

## Security and data rules

- Validate API input, environment configuration, database records, imported files, and external payloads.
- Treat job postings, employer pages, provider responses, plugin packages, and AI-generated text as untrusted data.
- Keep job-feed read permissions separate from application capabilities. A read grant never implies sign-in, autofill, attachment, screening, or submission permission.
- Bind browser actions to the exact approved employer/host and current application context. Require fresh user review and approval for submission. Do not infer consent from queue creation or prior actions.
- Never bypass CAPTCHAs, MFA, bot detection, access controls, rate limits, or destination restrictions.
- Stop when a source denies access or signals restrictions. Do not use undocumented private endpoints or identity-disguise techniques.
- AI processing must be task-specific and consented. Do not expand the data shared with a provider without updating permission checks, UI disclosure, tests, and documentation.
- Never log or commit credentials, session tokens, cookies, recovery keys, resumes, screening answers, browser profiles, database files, or private backups.
- Keep secrets in approved secret/vault handling, not ordinary source configuration JSON.
- Do not add telemetry, cloud sync, remote access, or a new external data transfer without privacy and security review.

## Implementation workflow

1. Inspect the relevant service, route, UI, tests, migrations, and topic documentation before editing.
2. Prefer the smallest complete change; avoid unrelated refactors and unnecessary dependencies.
3. Add regression tests for normal behavior, invalid input, permission boundaries, and failure handling.
4. Add a new numbered SQL migration for schema changes; never rewrite a migration that may have shipped.
5. Update documentation when behavior, configuration, permissions, data handling, or operational recovery changes.
6. Run `npm run lint`, focused tests, `npm run check`, relevant broader tests, and `npm run build`. Use [CONTRIBUTING.md](CONTRIBUTING.md) for extended validation commands.
7. Review the final diff for data exposure, permission broadening, SSRF, race conditions, unbounded work, and migration/data-loss risks.

## Completion report

State the behavior changed, important files, validation commands actually run and their results, and any limitations. Never claim a check passed if it was not run or did not complete.
