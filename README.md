# Maxer

**A local-first workspace for job discovery, career exploration, resume preparation, and application management.**

Maxer brings job search and application preparation into one private workspace on the user's computer. It can search configured job sources, explain role matches, support career planning, prepare job-specific documents, and organize application work.

Maxer is actively developed. Provider coverage, browser workflows, and deployment support vary by integration; a feature being recognized by the UI does not mean every employer or workflow is supported.

## What it includes

- **Job discovery:** search configured public feeds, documented APIs, and reviewed sources; save jobs and track source freshness.
- **Career planning:** explore occupations, compare requirements and labor-market context, and build learning plans.
- **Resume and cover-letter tools:** import and review profile information, tailor documents, edit designs, keep versions, and export PDF, DOCX, or TXT.
- **Application workspace:** organize applications, prepare materials, and use supported browser assistance with explicit user control.
- **Local-first storage:** keep workspace data on the device, with local backup and recovery workflows.

## Important boundaries

Reading a public job feed does not grant permission to sign in to an employer site, fill application forms, upload documents, or submit an application. Those are separate capabilities and remain subject to destination rules and user approval. Maxer must not bypass CAPTCHAs, MFA, access controls, rate limits, or explicit restrictions. Unknown or sensitive application questions require the user's review.

The supported production server is loopback-only. Maxer is not a hosted multi-user service.

## Run locally

Requirements: Node.js **26.13.0** (see `.nvmrc`) and npm **10.8.0 or newer**.

```bash
npm ci
cp .env.example .env
npm run dev
```

Open the local URL printed by Vite. To exercise scheduled ingestion and notifications during development, run the worker in a second terminal:

```bash
npm run worker
```

See the [development guide](docs/development.md) for test commands and optional tools. Do not expose the development server or production process to an untrusted network.

## Install a release

Download the release for your operating system and CPU architecture from the [GitHub Releases](https://github.com/AllenRogers6/maxer/releases) page. Review the release notes and verify the downloaded files against the published `SHA256SUMS` file before installing. Native installers and portable archives are published together when the platform build succeeds.

- **Windows x64:** run the NSIS `.exe` installer and follow its prompts, or extract the Windows ZIP to a user-writable folder and run `Start-Maxer.cmd`.
- **Linux x64:** run the AppImage after making it executable (`chmod +x ./<file>.AppImage`), install the Arch package with `sudo pacman -U ./<file>.pacman`, or extract the portable tarball and run `./start-maxer.sh`. A supported Secret Service keyring or KWallet is required for desktop database-key storage.
- **macOS Apple silicon:** open the ARM64 DMG and move Maxer to Applications, or extract the ARM64 tarball and open `Start-Maxer.command`.
- **macOS Intel:** open the x64 DMG and move Maxer to Applications, or extract the x64 tarball and open `Start-Maxer.command`.

The portable release bundles include their Node.js runtime and Playwright Chromium. Keep the extracted application directory together; do not move or delete files inside it. Maxer stores its workspace separately in the operating system's application-data directory. Back up that data before upgrading or moving to another computer.

Native desktop packages are built on their target operating systems. Code signing and macOS notarization are not configured as release prerequisites, so follow any operating-system trust prompts and verify checksums before running downloaded files. Do not install artifacts built for a different operating system or CPU architecture.

See [release notes and changes](CHANGELOG.md), [desktop requirements](docs/desktop.md), and [backup and restore](docs/backup-restore.md) before upgrading.

## Command-line interface

Maxer can also run headlessly through its CLI. It uses the same local database, encrypted keychain integration, worker, and authenticated API as the desktop application.

```bash
npm run cli -- help
npm run cli -- auth setup
npm run cli -- jobs list
npm run cli -- api routes
```

See the [CLI guide](docs/cli.md) for complete command discovery, scripting, uploads, exports, and database maintenance.

## Documentation

Start at the [documentation index](docs/README.md).

| Need | Guide |
| --- | --- |
| Set up a development environment | [Development](docs/development.md) |
| Use Maxer from a terminal | [CLI](docs/cli.md) |
| Run and extend the automated test suite | [Testing and verification](docs/testing.md) |
| Configure environment variables and integrations | [Configuration reference](docs/configuration.md) |
| Use or build the Electron application | [Desktop guide](docs/desktop.md) |
| Understand modules and runtime boundaries | [Architecture](docs/architecture.md) |
| Contribute code or documentation | [Contributing](CONTRIBUTING.md) |
| Report a security issue | [Security policy](SECURITY.md) |
| Configure first-run setup | [Onboarding](docs/first-run-onboarding.md) |
| Configure job sources safely | [Source access review](docs/source-access-review.md) |
| Understand application automation | [Application automation](docs/application-automation.md) |
| Back up or restore workspace data | [Backup and restore](docs/backup-restore.md) |
| Use the Chromium extension | [Browser extension](browser-extension/README.md) |
| Develop a Maxer plugin | [Plugin development](docs/plugins.md) |

## License

Maxer is licensed under the [GNU Affero General Public License v3 or later](LICENSE).

## Contributing

Bug reports, focused improvements, documentation fixes, and reviewed integrations are useful contributions. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Please do not put credentials, resumes, database files, browser profiles, or other personal data in issues or pull requests.

## Security and privacy

Read [SECURITY.md](SECURITY.md) before changing authentication, local storage, browser automation, source fetching, AI data flows, plugins, or permissions. Security reports should be made privately; do not publish vulnerability details in a public issue.
