# Database backup and restore

Maxer stores its Phase 1 workspace in one SQLite database, normally at `~/.local/share/maxer/maxer.sqlite`. The JSON data export is useful for portability, but is not a full database backup: it excludes the owner password verifier, sessions, login-attempt state, and migration metadata.

## Create a backup

Choose a private directory outside the live Maxer data directory. SQLite's online backup API captures a consistent snapshot, including committed WAL data, while the app is running.

```bash
mkdir -m 700 -p "$HOME/Backups/maxer"
npm run db:backup -- "$HOME/Backups/maxer/maxer-$(date +%F-%H%M%S).sqlite"
```

The command validates the source and snapshot with SQLite `quick_check`, refuses to overwrite an existing backup, and creates a mode-`0600` file. Keep backups on encrypted storage. A database backup contains private application notes and the local owner password verifier; protect it like the live database.

## Restore to an empty data directory

Stop both the Maxer web process and worker first. Restore refuses to replace an existing database or SQLite sidecar file. Use a new target directory and verify the restored app before switching your normal data directory.

```bash
mkdir -m 700 -p "$HOME/.local/share/maxer-restore"
MAXER_DATA_DIR="$HOME/.local/share/maxer-restore" npm run db:restore -- "$HOME/Backups/maxer/maxer-YYYY-MM-DD-HHMMSS.sqlite"
MAXER_DATA_DIR="$HOME/.local/share/maxer-restore" npm start
```

After confirming the restored workspace contains the expected jobs, application statuses, follow-up dates, and notes, stop the test instance. To use the restored data permanently, set `MAXER_DATA_DIR` to that directory in the normal launch environment. Do not point two running Maxer instances at the same database.

Restore applies the snapshot as-is. If it was created by an older Maxer version, pending migrations run on next startup. Keep the original database until the restored workspace is verified.

## Verify the implementation

Run `npm run test:backup-restore`. It creates an isolated owner, job, application, source, and schedule; takes an online backup; changes a note after the snapshot; restores into a clean directory; and verifies integrity, persisted records, snapshot consistency, file permissions, and overwrite protection. It deletes only its temporary test directories. CI runs the same rehearsal.

This does not replace periodically restoring a backup of your actual workspace. Phase 1 does not store resume/document files outside SQLite; future managed document storage must be backed up with the database.
