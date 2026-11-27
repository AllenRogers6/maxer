# Contributing to Maxer

Contributions should make Maxer more accurate, safer, easier to use, or easier to maintain. Small, reviewable changes are easier to validate than broad rewrites.

## Before starting

1. Read the [README](README.md) and [architecture guide](docs/architecture.md).
2. Read the relevant feature guide from the [documentation index](docs/README.md).
3. For changes involving personal data, credentials, external services, plugins, or browser automation, read [SECURITY.md](SECURITY.md) and the [threat model](docs/security/threat-model.md).
4. For a substantial behavior or architecture change, open an issue first so the scope and acceptance criteria can be discussed.

Do not use public issues for security vulnerabilities. Follow the private reporting instructions in [SECURITY.md](SECURITY.md).

## Development environment

Use the exact Node.js version in `.nvmrc` (26.13.0) and npm 10.8.0 or newer. Python 3.12 is needed for the browser-worker protocol tests.

```bash
npm ci
cp .env.example .env
npm run dev
```

Vite prints the local development URL. The server binds to loopback. The optional background scheduler runs separately:

```bash
npm run worker
```

The worker is useful when testing scheduled source ingestion, notifications, and other background jobs. Keep `.env` local; never commit secrets or real workspace data.

## Validation

Run the narrowest relevant tests while developing, then validate the broader change before requesting review.

```bash
npm run lint
npm run docs:check
npm run check
npx vitest run src/lib/server/example.test.ts
npm run test:twice
npm run build
npm run verify
```

Use `npm run lint:fix` to apply safe automatic Oxlint fixes, then rerun `npm run lint`. Replace the example test path with the test covering your change. Useful additional checks include:

```bash
npm run test:e2e
npm run test:browser-worker
npm run test:desktop
npm run test:backup-restore
npm run test:document-exports
npm audit --audit-level=high
```

Install the Playwright browser before running E2E tests:

```bash
npx playwright install chromium
```

The document-export interoperability test uses LibreOffice and Poppler. The browser-worker protocol tests use Python 3.12. CI runs additional checks and should be treated as the final validation gate. Report checks you actually ran and their results; do not describe an unrun check as passing.

## Code and design expectations

- Keep changes focused. Avoid unrelated refactors, speculative abstractions, placeholder implementations, and unnecessary dependencies.
- Follow the existing TypeScript, Svelte, and SQL conventions. Use strict types and validate untrusted input at boundaries.
- Put domain behavior in reusable modules under `src/lib`; keep route handlers focused on authentication, validation, orchestration, and responses.
- Keep long-running work in the background worker rather than holding request handlers or database transactions open during network activity.
- Add tests for success, invalid input, permission denial, and failure/recovery paths where relevant.
- Preserve accessibility, keyboard behavior, responsive layouts, and useful user-facing error states.
- Update the relevant documentation when behavior, configuration, permissions, data handling, or recovery procedures change.

## Data and security requirements

- Treat job descriptions, employer pages, provider responses, imported files, plugin packages, and AI output as untrusted input.
- Do not weaken loopback binding, SSRF protections, source access policies, browser host checks, or destination permission checks to make a test pass.
- Job-feed permission and application permission are separate. Never infer sign-in, autofill, attachment, screening, or submission authorization from permission to read job listings.
- Never bypass CAPTCHAs, MFA, bot detection, access controls, rate limits, or destination restrictions. Unknown or sensitive application answers must remain user-reviewed.
- Obtain explicit consent for external AI processing and send only the data required for the specific task.
- Never log or commit passwords, tokens, cookies, recovery keys, real resumes, application answers, browser profiles, database files, or private backups.
- Keep user data outside the repository and web root. Do not add telemetry or remote data transfer without explicit product and privacy review.
- Check dependency maintenance, license, security posture, and runtime compatibility before adding a package.

## Database and migration changes

Database schema changes require a new numbered SQL migration under `drizzle/` and registration in the migration runner. Do not edit an already released migration to change its behavior. Preserve existing records, test fresh and upgraded databases, and update backup/restore or export behavior when the schema affects those formats.

Keep SQL migrations, tests, and application changes in the same pull request. See [backup and restore](docs/backup-restore.md) before changing encryption, database paths, or recovery behavior.

## Pull requests

A good pull request:

- Explains the user problem and the behavior being changed.
- States important assumptions, limitations, and compatibility effects.
- Includes focused tests and the exact validation commands/results.
- Updates documentation and examples when needed.
- Includes screenshots or a short recording for meaningful UI changes.
- Calls out migrations, security/privacy effects, data-loss risks, or operational changes.
- Does not include unrelated formatting, generated build output, secrets, or personal data.

Use the pull request template. Keep the title specific; a conventional prefix such as `feat:`, `fix:`, `docs:`, or `test:` is helpful but not enforced.

## Documentation contributions

Prefer the existing topic guide over adding another overlapping document. Add new material to the [documentation index](docs/README.md), run `npm run docs:check` to validate local links and heading anchors, and remove instructions that no longer match the implementation. Keep examples minimal and safe to copy. Configuration names must match `.env.example` or the code that reads them.

## Review and merge

A maintainer may request a narrower scope, additional tests, or documentation changes. Address review comments in follow-up commits and keep the PR focused. Do not merge your own contribution unless repository permissions and project policy explicitly allow it.
