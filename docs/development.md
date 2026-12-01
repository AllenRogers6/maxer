# Development setup

This guide covers a local development checkout. For contribution expectations, see [CONTRIBUTING.md](../CONTRIBUTING.md).

## Requirements

- Node.js **26.13.0**, pinned in `.nvmrc`.
- npm **10.8.0 or newer**, as declared in `package.json`.
- Python **3.12** for the browser-worker protocol tests.
- Git and network access for dependency installation. PDF font preparation downloads pinned upstream font sources when its local cache is empty.

Optional tools:

- Playwright Chromium for browser end-to-end tests.
- LibreOffice Writer and Poppler utilities for document export interoperability checks.
- A local AI runtime/model or server-side provider key only when testing those integrations.

## Install and start

```bash
npm ci
cp .env.example .env
npm run dev
```

Vite prints the local URL. The development server binds to `127.0.0.1`; do not change it to a public interface to make development easier.

The scheduler and ingestion worker are separate from the Vite development server. Start it in a second terminal when testing background behavior:

```bash
npm run worker
```

Configuration belongs in the untracked `.env` file. Start from [.env.example](../.env.example); only configure credentials for integrations you intend to test. Never commit `.env`, database files, browser profiles, or real user documents.

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run cli -- help` | Run Maxer headlessly through the CLI |
| `npm run test:cli` | Test CLI routing, local-only URL policy, and destructive-action guards |
| `npm run dev` | Start the local SvelteKit/Vite development server |
| `npm run worker` | Start the scheduled/background worker |
| `npm run lint` | Run Oxlint across JavaScript, TypeScript, and Svelte script blocks |
| `npm run lint:fix` | Apply safe automatic Oxlint fixes |
| `npm run docs:check` | Check local Markdown links and heading anchors |
| `npm run audit:repository` | Inventory unused exports/files/dependencies and duplicate implementation fragments |
| `npm run check` | Run Svelte and TypeScript checks, including component-template diagnostics |
| `npm test` | Run the Vitest suite once |
| `npm run test:twice` | Run the full Vitest suite twice |
| `npm run build` | Create the production build |
| `npm run verify` | Run the broad local validation sequence defined in `package.json` |
| `npm run test:e2e` | Run Playwright end-to-end tests |
| `npm run test:browser-worker` | Run Python browser-worker protocol tests |
| `npm run test:desktop` | Run Electron main-process and desktop helper tests |
| `npm run test:backup-restore` | Rehearse encrypted database backup and restore |
| `npm run test:document-exports` | Verify generated PDF/DOCX interoperability |

Oxlint checks JavaScript/TypeScript files and the `<script>` blocks in Svelte components. Svelte markup, template expressions, component diagnostics, and accessibility warnings remain covered by `svelte-check` through `npm run check`; Oxlint does not replace it. The lint config treats correctness findings as errors and reports suspicious/performance findings as warnings.

The `predev`, `precheck`, `pretest`, and `prebuild` lifecycle scripts prepare PDF fonts automatically. The prebuild step also generates the CLI's API route catalog from the SvelteKit route tree. On a clean checkout this may require network access to fetch the pinned source files. Generated font assets are ignored by Git.

## Focused tests

Vitest tests live next to the module they cover under `src/lib`. Run one file while iterating:

```bash
npx vitest run src/lib/server/resume-matching.test.ts
```

Replace the path with the relevant test. For UI or browser behavior, add or update a Playwright test when the existing harness covers the workflow.

## Extended validation

Install Chromium before the E2E suite:

```bash
npx playwright install chromium
npm run test:e2e
```

The document-export test requires LibreOffice and Poppler on the host. CI also installs the font-subsetting Python requirements from `requirements-pdf-fonts.txt`. Run `npm run docs:check` after editing documentation. It checks local Markdown destinations and heading anchors without requiring network access; external links are not fetched. The broad `npm run verify` command runs Oxlint, the local documentation-link check, Svelte/TypeScript checks, the test suite twice, the production build, ATS/browser fixture tests, backup/restore rehearsal, browser-worker tests, and desktop tests. CI adds dependency auditing and end-to-end validation.

Run the repository-wide static inventories while cleaning up or consolidating source:

```bash
npm run audit:unused
npm run audit:duplicates
```

Run dependency review after changing dependencies:

```bash
npm audit --audit-level=high
```

## Database changes

Schema changes belong in a new numbered SQL file in `drizzle/`, registered in the migration sequence in `src/lib/server/db/index.ts`. Existing migrations are immutable once they may have shipped. Test both a fresh database and an upgraded database with existing data. Review [backup and restore](backup-restore.md) and [database encryption](security/database-at-rest-encryption.md) before changing database or key handling.
