# First-run setup and profile onboarding

A fresh Maxer installation opens an optional pre-account workspace setup at `/welcome`. Users can continue directly to local account creation or skip the setup entirely. These choices are stored in browser-local setup draft state until the account is created.

## Before account creation

The optional setup includes:

- Appearance: system/light/dark mode, built-in accent palettes, a custom accent color, simple/advanced interface mode, and motion preference.
- Local AI: optionally connect an existing GGUF model and `llama-server` executable discovered in common model folders and executable search paths, or enter their absolute paths. This pre-account step only adopts existing files. After account creation, the AI Model Setup Wizard in Settings can assess hardware, download supported models and the llama.cpp runtime, verify checksums, and test/configure local inference.
- Job sources: add supported Greenhouse, Lever, Ashby, or SmartRecruiters employer boards by name and public board identifier. Additional providers, custom feeds, and permission-reviewed sources can be configured later from Sources.

Automatic updates are opt-in. The setting is disabled when the installed platform or build does not have a supported HTTPS update feed. Linux package installations continue to use their system package manager.

## Local account and guest mode

The local owner account is created after the optional setup. Account creation requires a password of at least 12 characters and a matching confirmation. Both fields can be revealed while typing. Maxer does not create an online account.

Guest mode creates a real, temporary local workspace with the same features as an owner workspace. Its database, documents, backups, and downloaded local assets persist when Maxer is closed and reopened, then are removed the next time the operating system starts. The OS-backed database encryption key and desktop configuration are retained. Use the temporary-profile banner to set a password and convert the workspace into a permanent local account before restarting the computer.

## Profile onboarding after account creation

After creating an owner account, the four-step profile wizard collects:

- Contact and location details used when preparing applications.
- Professional summary, skills, work history, education, certifications, projects, links, and other profile evidence.
- Target roles, industries, employment types, work arrangement, remote preference, compensation floor, search radius, commute preference, shifts, and keyword filters.
- A final review and explicit confirmation before information is saved as the confirmed profile.

Users can upload a PDF or DOCX resume, or choose one already stored in Maxer. Local extraction fills editable fields; nothing is confirmed until the user reviews and completes the wizard. Resume upload and parsing failures do not prevent manual profile entry.

The profile wizard can be skipped at any point. Skipping marks profile onboarding as deferred rather than preventing use of the workspace. It can be reopened later from Preferences → Setup wizard. Users can also edit their confirmed details from the Documents profile area.

On completion, the API validates the full profile and supported search-preference values, stores the confirmed profile and matching preferences, then writes `preferences.onboarding_completed_at`. Migration 0076 backfills this for already-initialized owners so application updates do not force existing workspaces through a new profile flow.

Profile and resume data remain in Maxer's private local data directory. Resume extraction is local. AI document assistance remains a separate, action-specific consent flow; onboarding does not send resume content to an AI provider.
