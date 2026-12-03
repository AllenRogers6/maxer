# Encrypted workspace migration and optional sync

Maxer remains local-first. Workspace databases and personal files stay on the device unless the user explicitly exports a transfer bundle or places an encrypted profile-sync file in a file-sync folder.

## Move a complete workspace to another device

The SQLCipher database key is normally wrapped by the current device's OS key store. The `database-key.enc` sidecar from a normal database backup is intentionally not portable. Use a portable workspace transfer when moving a complete workspace to a different device or OS account.

A transfer folder includes:

- A consistent, integrity-checked SQLCipher database snapshot. The snapshot is re-keyed during import.
- Files beneath the workspace `resumes/` and `plugins/` directories, plus the small `desktop-settings.json` preferences file, encrypted individually.
- An encrypted manifest containing the database transfer key, relative file paths, sizes, and SHA-256 file digests.

The whole transfer is protected with AES-256-GCM. A key is derived from the passphrase using scrypt (N=131072, r=8, p=1). The passphrase is prompted without terminal echo and is never saved by Maxer. A transfer folder contains ciphertext only; the index and file paths are encrypted as well.

### Export on the source device

Quit Maxer completely, including any tray or background process. The desktop migration command requires exclusive access to the workspace. From a terminal, run:

```bash
maxer --workspace-export /media/backup/maxer-transfer
```

The parent directory must exist and the destination folder must not already exist. Export from a running Maxer build, then import into the same or a newer Maxer version; never import a database created by a newer build into an older build. The destination applies any pending migrations at next startup. Maxer stops its managed worker/server, snapshots the database, creates the encrypted transfer folder, and exits. Enter a new passphrase when prompted.

### Import on the destination device

Configure a new, empty data directory. The operating system key store must be available to Maxer before importing:

```bash
MAXER_DATA_DIR="$HOME/.local/share/maxer-import" maxer --workspace-import /media/backup/maxer-transfer
```

Enter the same transfer passphrase. Maxer provisions a new database key through the destination device's OS-backed storage, decrypts and validates the transfer, re-keys the SQLCipher database, verifies the imported files, and publishes the workspace. Start Maxer normally with the same `MAXER_DATA_DIR` afterward.

The import refuses to overwrite a non-empty workspace. It removes source-device session tokens and failed-login counters from the imported database, so you must sign in again on the destination. Keep the original source workspace and transfer folder until the destination has opened successfully and you have reviewed its data.

### Portable/server runtime

A non-Electron deployment must provide the database key through its secret manager. Export:

```bash
MAXER_DATABASE_KEY="$MAXER_DATABASE_KEY" npm run workspace:export -- /safe-backups/maxer-transfer
```

Import into a separate empty data directory using a new destination key:

```bash
MAXER_DATA_DIR="$HOME/maxer-import" MAXER_DATABASE_KEY="$NEW_DESTINATION_KEY" npm run workspace:import -- /safe-backups/maxer-transfer
```

Use an interactive terminal for the hidden passphrase prompt. For non-interactive automation, set `MAXER_WORKSPACE_TRANSFER_PASSPHRASE` from a protected secret source for the single command; do not put the passphrase directly in shell history or command arguments.

## Transfer limits and exclusions

Portable workspace transfer includes the SQLCipher database, resume files, installed plugin packages, and desktop update preference. The database snapshot includes workspace records and encrypted Vault/browser-profile ciphertext; the transfer does not decrypt or export those secrets separately. The database is re-keyed to the destination key on import.

The transfer does not include local AI model directories, external application binaries, browser binaries, system keyrings, provider OAuth configuration stored outside the workspace database, environment files, or the source device's OS-wrapped database-key sidecar. Reconfigure external services and local runtime paths on the destination device. Managed local-AI model/runtime files and custom data files outside `resumes/`, `plugins/`, and `desktop-settings.json` are not copied. Reinstall or reselect managed local-AI models and runtimes on the destination.

The file transfer supports at most 5,000 files, 100 MB per file, and 1 GB total for resume/plugin files. The database snapshot is separate from that file limit. Symlinks (including symlinked bundle subdirectories), non-regular files, unsafe or platform-reserved paths, corrupt ciphertext, incorrect passphrases, invalid database schema, database integrity failures, and file hash mismatches are rejected. Import uses a private staging directory and does not publish the database until validation succeeds.

An interrupted export can leave a hidden `.workspace-transfer-*` directory under the source data directory. It may contain a temporary plaintext SQLite snapshot before encryption; an interrupted import can leave a private `.workspace-import-*` staging directory containing restored resume/plugin files. Close Maxer and inspect these hidden directories after an interrupted transfer. Remove only stale transfer directories after confirming no transfer process is running. Filesystem deletion is not guaranteed secure erasure, so keep the data directory on encrypted storage.

Keep the transfer folder and passphrase separately protected. Anyone who obtains both can restore the workspace. The passphrase is not recoverable by Maxer.

## Optional encrypted personalization sync

The **Settings → Personalization profiles** page can export and import a separate encrypted `.maxer-sync` file. It is designed to be placed manually in a folder synchronized by a file service such as Syncthing, Nextcloud, or another provider the user controls. Maxer does not host the file or synchronize it automatically.

This smaller sync format contains only saved job-search, recommendation, and market-data preferences. It does not sync job/application records, resumes, contacts, browser state, Vault data, provider credentials, browser/automation settings, session or Vault timeout settings, or account security permissions. Export/import sends the passphrase and encrypted bundle to the local Maxer process for encryption and decryption. The external file-sync provider receives only the encrypted file; the passphrase is not stored as a workspace setting. The same passphrase is required on each device; bundle IDs and encrypted import receipts prevent accidentally importing the same file twice. Stable profile IDs allow later snapshots to update the same profile instead of creating another copy. Imports compare ISO update timestamps, preserve the newer revision, and carry deletion tombstones so a removed profile is not resurrected by an older snapshot. A profile imported from a different workspace with a conflicting name receives an `(Imported)` suffix.

The sync file is a user-managed snapshot, not a live multi-writer database. When the same profile is edited independently on multiple devices, the newest recorded update timestamp wins; local clock skew can affect that ordering. Avoid concurrent edits and use one device as the source of truth when practical. Deleting a Maxer workspace removes local installed plugin package files and saved profiles, but it does not delete copies of a sync file already placed in external folders; remove those copies separately under the file-sync provider's retention rules.

Run `npm run test:workspace-transfer` to rehearse encrypted export/import, destination-key re-encryption, session invalidation, integrity checks, tamper rejection, and symlink rejection.
