# Database and private-data backup and restore

The current Maxer backup command snapshots the SQLite database. The workspace also stores resume files in a sibling resumes/ directory under MAXER_DATA_DIR. The current JSON export includes resume files as Base64 but excludes the owner password verifier, sessions, login-attempt state, and migration metadata.

**Important:** The planned credential vault and persistent browser profiles are not yet implemented. When added, they must have a separate encrypted backup/export flow. Do not copy plaintext credentials, browser cookies, or unlocked browser profiles into ordinary backups. A database-only backup must never be described as a complete backup of future vault/profile data.

## Create a current database backup

Choose a private directory outside the live Maxer data directory. SQLite's online backup API captures a consistent snapshot, including committed WAL data, while the app is running.

```bash
mkdir -m 700 -p "$HOME/Backups/maxer"
npm run db:backup -- "$HOME/Backups/maxer/maxer-$(date +%F-%H%M%S).sqlite"
```

The command validates the source and snapshot with SQLite quick_check, refuses to overwrite an existing backup, and creates a mode-0600 file. Keep backups on encrypted storage. A database backup contains private application notes and the local owner password verifier; protect it like the live database.

## Restore to an empty data directory

Stop the Maxer web process and worker first. Restore refuses to replace an existing database or SQLite sidecar file. Use a new target directory and verify the restored app before switching your normal data directory.

```bash
mkdir -m 700 -p "$HOME/.local/share/maxer-restore"
MAXER_DATA_DIR="$HOME/.local/share/maxer-restore" npm run db:restore -- "$HOME/Backups/maxer/maxer-YYYY-MM-DD-HHMMSS.sqlite"
MAXER_DATA_DIR="$HOME/.local/share/maxer-restore" npm start
```

After confirming the restored workspace contains expected jobs, application statuses, follow-up dates, and notes, stop the test instance. Do not point two running Maxer instances at the same database.

## Future vault and browser-profile backup requirements

When the encrypted vault is implemented:
- Vault backup must be a separate, explicit user action.
- Export only authenticated ciphertext and required version/KDF metadata; never export plaintext secrets by default.
- Require recent authentication and clearly explain the recovery-key/master-password dependency.
- Verify encrypted restore into a new location before replacing an existing vault.
- Treat persistent browser profiles as highly sensitive. Do not include them automatically; provide a separate opt-in encrypted backup only after profile-lock and restore behavior is security-reviewed.
- Explain that deleting a live file cannot guarantee removal from filesystem snapshots, SSD remapping, or existing external backups.

## Verify the existing implementation

Run npm run test:backup-restore. It creates an isolated owner, job, application, source, and schedule; takes an online backup; changes a note after the snapshot; restores into a clean directory; and verifies integrity, persisted records, snapshot consistency, file permissions, and overwrite protection. CI runs the same rehearsal.

This does not replace periodically restoring an actual workspace backup. The current database-only backup does not contain resume binaries. For a complete backup of the current implementation, copy the resumes/ directory from the same data directory into the private backup location and restore it beside the database in the target data directory.
