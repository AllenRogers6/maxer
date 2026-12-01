# Maxer CLI

Maxer includes a headless command-line interface backed by the same SvelteKit API, domain services, database, and background worker as the desktop application. The CLI is an alternate interface to the existing local workspace; it does not maintain a separate database or reimplement product rules.

## Requirements

- Maxer built from source or an installed desktop release.
- Node.js 26.13+ and npm 10.8+ for source checkouts.
- An OS keychain supported by the desktop runtime when the workspace database is encrypted.
- A terminal for interactive password prompts. Scripts can use `--password-stdin`.

## Start

From a source checkout:

```bash
npm ci
npm run cli -- help
npm run cli -- auth setup
npm run cli -- status
npm run cli -- install-shell
```

The first source-checkout invocation downloads the pinned Electron runtime through npm when it is not already installed. Electron runs the CLI entry point without opening a window. It retrieves the existing database key through Electron's OS-backed secure storage.

When the desktop app's local server is already running, the CLI reuses it. Otherwise, it starts the local server and worker headlessly for the command, then shuts down the child processes when the command finishes. The production server remains bound to loopback.

On an installed desktop release, run the app executable once with `--maxer-cli install-shell` to install a user-level `maxer` command. Examples:

```bash
# Linux AppImage
./Maxer.AppImage --maxer-cli install-shell

# macOS
/Applications/Maxer.app/Contents/MacOS/Maxer --maxer-cli install-shell

# Windows PowerShell
& "$env:LOCALAPPDATA\Programs\Maxer\Maxer.exe" --maxer-cli install-shell
```

On Linux and macOS this installs to `~/.local/bin/maxer`; on Windows it creates `%LOCALAPPDATA%\Maxer\bin\maxer.cmd`, which must be added to the user PATH.

## Authentication

Maxer keeps the existing single-owner authentication model. No separate CLI password or API token is created.

```bash
maxer auth setup
maxer auth login
maxer auth status
maxer auth logout
```

Passwords are read without echoing them in interactive terminals. For automation, pass a password on standard input rather than as a command-line argument:

```bash
printf '%s\n' "$MAXER_PASSWORD" | maxer auth login --password-stdin
```

The resulting owner session is encrypted using Electron's OS-backed safe storage and stored in the Maxer data directory with restrictive file permissions. It uses the normal Maxer session expiration and server-side revocation behavior. Logout revokes the session and removes the local encrypted token.

## Discover every API capability

The API route catalog is generated from the SvelteKit route tree during build and refreshed by the source-checkout launcher. It lists all registered API paths and supported HTTP methods:

```bash
maxer routes
maxer routes applications
maxer api routes local-ai
maxer resources
```

New API endpoints appear in this catalog automatically when they are added to the application. The generic API command is the completeness mechanism: any local `/api/` route can be called without waiting for a dedicated shortcut.

```bash
maxer api GET /api/jobs
maxer api POST /api/searches --data '{"searchQuery":"software developer","locationLabel":"Minneapolis"}'
maxer api PATCH /api/applications/APPLICATION_ID --data '{"status":"interview_scheduled"}'
maxer api DELETE /api/jobs/JOB_ID --yes
```

Methods supported: `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, and `OPTIONS`. API paths must be local `/api/` paths; remote URLs and non-loopback server URLs are rejected.

## Resource commands

Common API collection endpoints also have concise resource commands. Resource actions are validated against the generated route catalog:

```bash
maxer jobs list
maxer jobs search --data '{"searchQuery":"software developer"}'
maxer jobs create --data '{"title":"Software Developer","employerName":"Example","url":"https://example.com/jobs/1"}'
maxer jobs delete JOB_ID --yes

maxer applications list
maxer applications create --data '{"jobId":"JOB_UUID"}'
maxer applications update APPLICATION_ID --data '{"status":"preparing"}'

maxer jobs tailor JOB_ID --data '{"intensity":"standard","template":"modern"}'
maxer jobs cover-letter JOB_ID --data '{"tone":"formal","targetWords":300}'
maxer resume-tailorings list
maxer resume-tailorings create --data '{"jobId":"JOB_UUID","intensity":"standard"}'
maxer cover-letters list

maxer profile get
maxer profile update --data @profile.json --confirm

maxer sources list
maxer resumes list
maxer accounts list
maxer local-ai list
maxer plugins list
```

Not every resource supports every action. The CLI checks the actual registered methods and reports the route to use when an action is not available. Use `maxer api routes RESOURCE` to discover nested operations such as exports, imports, approvals, document generation, or model installation.

### Resume Studio and CV Studio

Saved Resume Studio and CV Studio documents have dedicated commands and remain separated by studio type:

```bash
maxer resume-builder list
maxer resume-builder get DOCUMENT_ID
maxer resume-builder create --data @resume-document.json
maxer resume-builder update --data @updated-resume-document.json
maxer resume-builder export --data @resume-export.json --output resume.pdf

maxer cv-studio list
maxer cv-studio get DOCUMENT_ID
maxer cv-studio create --data @academic-cv.json
maxer cv-studio update --data @updated-cv.json
maxer cv-studio export --data @cv-export.json --output cv.pdf

maxer resume-builder designs list
maxer resume-builder preview DOCUMENT_ID --output resume-preview.pdf
maxer resume-builder designs create --data @resume-design.json
maxer resume-builder designs update --data @updated-resume-design.json
maxer resume-builder designs delete DESIGN_ID --yes

maxer cv-studio designs list
maxer cv-studio designs create --data @cv-design.json
maxer cv-studio designs update --data @updated-cv-design.json
maxer cv-studio designs delete DESIGN_ID --yes
```

Document updates must include the saved document `id` and current `expectedVersion`. Design updates also use their optimistic version field. CV Studio uses the academic CV template catalog and requires a title beginning with `CV · `; its saved designs are scoped independently from Resume Studio. Document exports accept PDF, DOCX, or TXT formats. The list and detail API routes are owner-authenticated and return `private, no-store` responses.

## Request bodies and file transfer

`--data` accepts JSON text, a JSON file prefixed with `@`, or `-` to read JSON from standard input:

```bash
maxer api PUT /api/profile --data @profile.json --confirm
cat search.json | maxer api POST /api/searches --data -
```

Use repeatable `--file` arguments for multipart uploads. Additional multipart text values can be supplied with repeatable `--field NAME=VALUE`; repeat `--file-field NAME` to target corresponding upload fields. `--header NAME=VALUE` accepts Authorization and X-* headers for endpoints that use scoped tokens:

```bash
maxer api POST /api/resumes --file ./resume.pdf
maxer api POST /api/extension/jobs/import/bulk --file ./jobs.json --file-field file
```

Use `--output PATH` to save PDF, DOCX, ZIP, JSON, or other response bytes to a file. The CLI writes files with owner-only permissions by default.

## Machine-readable output and scripting

```bash
maxer jobs list --json
maxer api GET /api/profile --json
maxer --json applications list
```

JSON output is intended for scripts and automation. HTTP failures produce a non-zero exit status; authentication failures explain how to log in. The generic API command uses the same request validators and response status codes as the desktop application.

Global options:

| Option | Meaning |
| --- | --- |
| `--json` | Compact JSON output |
| `--raw` | Print text responses without JSON formatting |
| `--url URL` | Override the local loopback server URL for this invocation |
| `--data JSON` | Supply a JSON body |
| `--file PATH` | Upload a multipart file; repeat to attach multiple files |
| `--field NAME=VALUE` | Add a multipart field |
| `--header NAME=VALUE` | Add Authorization or X-* request headers |
| `--file-field NAME` | Set the multipart upload field name |
| `--output PATH` | Save the response body |
| `--timeout MS` | Set the request timeout (100–300000 ms) |
| `--yes` | Confirm destructive actions such as deletion or restore |
| `--confirm` | Confirm profile or sensitive changes after reviewing the supplied data |
| `--password-stdin` | Read an authentication password from standard input |

## Configuration and runtime

```bash
maxer status
maxer server status
maxer config show
maxer config set-url http://127.0.0.1:4173
maxer completion bash
maxer completion zsh
maxer completion fish
```

The server is started on demand by the headless Electron runtime when no local server is already running. Its worker is supervised for the duration of the CLI invocation and shut down when the command ends. For a persistent headless runtime, use `maxer server start`; it runs the local server and scheduler in the foreground until you press Ctrl+C. `maxer server status` checks the configured loopback endpoint without starting it. The CLI does not provide a remote server mode, a public bind address, or a second independent service account.

## Database encryption

The CLI exposes the desktop database-encryption controls:

```bash
maxer database encryption status
maxer database encryption enable --yes
maxer database encryption disable --yes
```

Enable/disable operations require explicit confirmation and refuse to run while a local Maxer server is detected. They use Electron's OS-backed keychain and the existing encryption maintenance script; no raw database key is accepted as a command-line argument. Enabling records the preference for the next startup. Disabling decrypts the database after integrity verification and retains an encrypted recovery copy. Restart Maxer after either change.

## Database backup and restore

Database backup and restore use the existing verified maintenance scripts and the OS-protected database key:

```bash
maxer backup create ./maxer-backup.sqlite
maxer backup restore ./maxer-backup.sqlite --yes
```

Restore requires the Maxer desktop app and local server to be stopped; the CLI checks for a running local server and refuses to proceed when one is detected. It validates the encrypted backup before moving the current database, WAL/SHM files, key envelope, and encryption mode into a private `restore-recovery/` archive. It then installs the verified database and matching key sidecar and enables database encryption. The recovery archive is retained so the previous workspace can be recovered manually if needed. The CLI asks for confirmation interactively and requires `--yes` in non-interactive use. Keep the matching key envelope produced by the backup operation; encrypted backups cannot be restored across unrelated OS keychains unless the matching deployment key is supplied.

For portable logical workspace exports and imports, use the corresponding endpoints discovered through `maxer api routes data`. These exports are distinct from encrypted database backups.

Workspace data deletion is intentionally separate from backup/restore and requires the account password plus the literal confirmation string:

```bash
cat > delete-confirmation.json <<'JSON'
{
  "password": "YOUR CURRENT MAXER PASSWORD",
  "confirmation": "DELETE"
}
JSON
chmod 600 delete-confirmation.json
maxer data delete --yes --data @delete-confirmation.json
rm -f delete-confirmation.json
```

This permanently deletes local workspace data and revokes the owner session. Keep the password out of shell history and remove the temporary file immediately after use.

## Safety boundaries

- CLI and desktop use the same single-owner session and permissions.
- API validation and authorization remain enforced server-side.
- Application submissions still require the existing fresh review and approval workflow. The CLI cannot bypass it.
- Browser automation remains restricted to approved hosts and supported adapters.
- The server rejects non-loopback Host headers and cross-origin mutations.
- CLI URL overrides accept only loopback hosts.
- The encrypted database key is never written to CLI configuration, shell history, or command arguments.
- The saved CLI session is encrypted with OS-backed safe storage; the plaintext session token is not written to disk.
- Do not put real resumes, credentials, exports, or database backups in source control.

The CLI exposes every registered HTTP API route, but it cannot reproduce interface-only gestures that have no API endpoint. The endpoint catalog and generic API command are the authoritative coverage mechanism.
