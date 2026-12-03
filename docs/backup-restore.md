# Database, resume, vault, and cluster backup/restore

Maxer encrypts its SQLite database at rest with the SQLCipher-compatible cipher in `better-sqlite3-multiple-ciphers`. The database, WAL and rollback journals are encrypted. The database encryption key is separate from the Credential Vault password and must be backed up through the supported key-recovery path.

Treat every backup as sensitive. A database backup may contain owner records, sessions, application notes, vault ciphertext, encrypted browser profiles, resumes metadata, and job-search history.

The backup command creates a random, owner-only temporary SQLite snapshot beside the destination, re-encrypts it with the database key, verifies it, and then publishes the encrypted file. The temporary snapshot is plaintext only during this conversion and is removed on normal completion; an abrupt process or system failure can leave an orphaned temporary file. Keep the destination directory on encrypted storage and inspect it for hidden `*.tmp` files after an interrupted backup. Unlinking a temporary file is not guaranteed secure erasure.

After a successful database backup, the desktop and portable/server backup script also writes `last-successful-backup.json` in the local Maxer data directory. Diagnostics uses this private local record to display the last successful backup time, filename, and recorded size. It checks whether that same external path still contains a regular file of the recorded size and, when recorded, whether the OS-wrapped key sidecar is present. This is status metadata, not a backup copy: it does not hash the full backup, continuously inspect its contents, prove that a restore will succeed, or discover backups that were created or moved outside that Maxer installation. Moving or renaming an external backup causes the status check to report it missing. The user still chooses the destination and is responsible for protecting the backup and its key material.

## Database backup

### Electron desktop

The desktop main process creates a random 256-bit key and wraps it with the operating system's secure-storage service. Linux requires Secret Service or KWallet; Maxer refuses the `basic_text` fallback.

Close Maxer before restoring. To create an encrypted backup, run:

```bash
Maxer --db-backup /absolute/path/to/maxer-backup.sqlite
```

The desktop backup contains a companion `maxer-backup.sqlite.key.enc` file when the OS-wrapped key is available. Keep the database and sidecar together. The sidecar can only be decrypted by the same OS account/keychain; it is not a portable recovery key.

To restore, choose a new empty data directory and run the desktop with that directory configured:

```bash
MAXER_DATA_DIR="$HOME/.local/share/maxer-restore" Maxer --db-restore /absolute/path/to/maxer-backup.sqlite
```

The matching `.key.enc` sidecar must be next to the database backup. Restore refuses to overwrite an existing database or key file. Start Maxer afterwards using the same `MAXER_DATA_DIR`.

A database backup/sidecar pair is bound to its original OS keyring. For a complete cross-device migration, use [portable encrypted workspace transfer](workspace-migration.md): run `maxer --workspace-export /path/to/new-transfer-folder` on Linux (or the Maxer executable on macOS/Windows), then `MAXER_DATA_DIR=/path/to/empty-destination maxer --workspace-import /path/to/transfer-folder` on the destination. The transfer prompts for a separate passphrase, includes the database, resume files, plugin packages, and desktop preferences, and re-keys the database to the destination OS-backed key. It refuses to overwrite a non-empty destination.

### Portable/server deployment

Supply `MAXER_DATABASE_KEY` as exactly 64 hexadecimal characters (32 random bytes) from a deployment secret manager. Generate the key once and retain it independently; never regenerate it for an existing database. The key is not stored in the database.

```bash
MAXER_DATABASE_KEY="$MAXER_DATABASE_KEY" npm run db:backup -- /safe-backups/maxer.sqlite
```

To restore into a fresh directory:

```bash
MAXER_DATA_DIR="$HOME/.local/share/maxer-restore" MAXER_DATABASE_KEY="$MAXER_DATABASE_KEY" npm run db:restore -- /safe-backups/maxer.sqlite
```

For the portable release archive, invoke the bundled Node executable directly:

```bash
MAXER_DATABASE_KEY="$MAXER_DATABASE_KEY" ./runtime/node scripts/backup.mjs /safe-backups/maxer.sqlite
MAXER_DATA_DIR="$HOME/.local/share/maxer-restore" MAXER_DATABASE_KEY="$MAXER_DATABASE_KEY" ./runtime/node scripts/restore.mjs /safe-backups/maxer.sqlite
```

On Windows portable releases, set the key and data paths in PowerShell and use the bundled executable:

```powershell
$env:MAXER_DATABASE_KEY = "<saved 64-character hexadecimal key>"
$env:MAXER_DATA_DIR = Join-Path $env:LOCALAPPDATA "Maxer"
& .\runtime\node.exe .\scripts\backup.mjs "D:\Backups\maxer.sqlite"
$env:MAXER_DATA_DIR = Join-Path $env:LOCALAPPDATA "Maxer-Restore"
& .\runtime\node.exe .\scripts\restore.mjs "D:\Backups\maxer.sqlite"
```

The default data directory matches the launcher on each platform: `%LOCALAPPDATA%\\Maxer` on Windows, `~/Library/Application Support/Maxer` on macOS, and `$XDG_DATA_HOME/maxer` (or `~/.local/share/maxer`) on Linux.

Use the same key for startup, backup, and restore. A backup without the matching key is unrecoverable. Server/portable backups do not contain the deployment secret. Store the database key in a separate protected secret manager.

## Pre-migration recovery copies

On first startup with a key, Maxer checkpoints the WAL, checks database integrity, creates and verifies an encrypted pre-migration backup, and then rekeys an existing plaintext database. Migration rehearsal runs against a separate copy before migrations are applied to the live database. If the database is busy or the backup/rehearsal fails, startup stops before running migrations.

Migration backups are stored under `MAXER_DATA_DIR/migration-backups` with restrictive file and directory permissions. Keep the matching database key with any recovery copy. Crash-injection tests and checks for orphaned plaintext temporary files remain release-matrix verification gates.

## Resume files

The database backup does **not** include resume files stored under `$MAXER_DATA_DIR/resumes/`. Copy that directory into the backup location separately and preserve its relative path, or include it in an encrypted filesystem-level backup. Restore the matching `resumes/` directory into the restored data directory before starting Maxer.

## Encrypted credential-vault backup

The Credential Vault page supports a separate encrypted JSON backup. The export includes the vault configuration, encrypted credential records, related account metadata, encrypted browser-profile snapshots, and the encrypted global reusable application-answer library. Reusable answers are copied only as ciphertext authenticated to the restored Vault data key; the archive never contains plaintext screening answers, passwords, recovery keys, cookies, or unencrypted browser state. New exports use payload version 2. Payload version 1 archives created before reusable answers were included remain supported and restore with an empty reusable-answer library.

1. Unlock the vault and reauthenticate when prompted.
2. Use the vault's backup/export workflow and supply the recovery key.
3. Store the resulting `maxer-encrypted-vault-backup-*.json` file separately from the device and keep the recovery key separately.
4. Protect the backup as sensitive ciphertext; anyone with the backup and its recovery key can restore the vault.

To restore a vault backup, use a fresh workspace whose vault has not already been initialized, open the Credential Vault page, select the encrypted JSON file, and provide its recovery key. Restore requires an authenticated owner session and validates the encrypted payload, account/platform references, and authentication of every reusable-answer ciphertext before committing the vault and answer records in one transaction. It will not overwrite an existing vault.

The ordinary JSON workspace export deliberately omits `application_answer_library`: detached ciphertext cannot be decrypted without the matching Vault data key, and screening answers must never be exported as plaintext. Use the encrypted Vault archive to transfer reusable answers to another empty workspace. The Vault-only archive does not include application-specific `application_answer_drafts`, which remain tied to their application IDs; preserve those with a full encrypted database backup and its database key.

Workspace JSON export format version 32 and later includes `career_learning_resources`, `career_learning_recommendation_preferences`, and `application_submission_documents`. Version 33 adds the append-only `job_decision_events` history, including each selected decision and its optional reason. This preserves saved links, user notes, access classifications, hidden-resource choices, and per-submission document fingerprints and provenance metadata, plus application-linked interview rounds, practice answers, STAR stories, preparation checklists, entered offer terms, offer comparison inputs, user priority ratings, and Coming Up planner entries. Planner entries are ordinary workspace data; encrypted Vault contents and screening answers remain excluded. Version 38 adds saved workspace personalization profiles, encrypted sync import receipts, and cross-device profile deletion tombstones; version 39 adds self-assessed resume skill levels and user-selected links from skills to their supporting experience bullets or project records. These are profile data, not credentials or independent verification results. Workspace exports still exclude sync passphrases, encryption keys, and bearer credentials. Submission records contain hashes and document metadata only; exported file contents are not duplicated, and Vault contents or screening answers remain excluded.

A database backup already contains the encrypted vault rows and can be restored as a whole. The separate encrypted vault export is useful when transferring the vault into a different, otherwise-empty workspace.

## Independent-database clusters

Each sharded node has its own SQLite database and data directory. Back up every node independently, including the coordinator. The coordinator database contains cluster membership, assignments, and leases; worker databases contain local source state, postings, and their federated mirrors. Public job records are synchronized, but applications, resumes, credentials, saved/hidden dispositions, and recommendation feedback are not federated.

Keep each node's encrypted vault backup and resume directory with that node's private backup set. A cluster restore requires restoring node databases and their associated files independently, preserving node IDs and cluster configuration, then verifying membership through the authenticated cluster status endpoint. See [distributed sharding](distributed-sharding.md).

## Verify

To validate a specific encrypted database backup without changing the active workspace, supply its matching database key and run:

```bash
MAXER_DATABASE_KEY="$MAXER_DATABASE_KEY" npm run db:verify -- /safe-backups/maxer.sqlite
```

The command restores the selected file into a newly created, private temporary data directory, checks SQLite integrity, foreign-key consistency, and required Maxer tables, then removes the temporary restore. It does not overwrite the active database or modify the source backup. This verifies the database backup can be restored with the supplied key; it does not include external resume files, prove that the OS keychain can unwrap a sidecar on another device, or replace launching the restored workspace and checking its application data. It requires an explicit path and does not scan or inventory arbitrary backup locations.

Run the automated rehearsal:

```bash
npm run test:backup-restore
```

The rehearsal creates an isolated workspace, takes an online database backup, changes data after the snapshot, restores to a clean directory, and verifies integrity, snapshot consistency, record persistence, file permissions, and overwrite protection. It also creates reviewed and unreviewed application-specific screening-answer drafts, verifies their ciphertext and Vault-key decryption after restore, and confirms that post-backup edits are not included in the restored snapshot. Periodically perform a real restore of an encrypted backup; a successful backup command alone does not prove recoverability.

Deleting a live file does not guarantee removal from filesystem snapshots, SSD remapping, or existing external backups. Use encrypted storage and a retention policy for all backup copies.

When Electron reports `shouldReEncrypt` for an OS-wrapped database key, startup decrypts the envelope once and atomically replaces the live `database-key.enc` with an envelope protected by the current OS keychain. Restore reads a selected backup sidecar without modifying the source backup.
