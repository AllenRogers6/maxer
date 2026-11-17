# Database, resume, vault, and cluster backup/restore

Maxer stores the local workspace in `MAXER_DATA_DIR` (default `~/.local/share/maxer`). The SQLite database contains application data and encrypted vault/profile ciphertext. Resume document binaries are stored separately under the same data directory. Treat every backup as sensitive.

## Database backup

Stop Maxer and its worker for the simplest consistent offline backup. The command also uses SQLite's online backup API, so it can snapshot a running database.

```bash
mkdir -m 700 -p "$HOME/Backups/maxer"
npm run db:backup -- "$HOME/Backups/maxer/maxer-$(date +%F-%H%M%S).sqlite"
```

The script validates the source and snapshot with SQLite `quick_check`, refuses to overwrite an existing file, creates a mode-0600 backup, and stores it outside the live data directory. The database contains the local owner password verifier, sessions, application notes, vault metadata, encrypted vault credentials, and encrypted browser-profile records. Vault secrets and browser profiles are stored as ciphertext, not plaintext.

The database backup does **not** include resume files stored under `$MAXER_DATA_DIR/resumes/`. Copy that directory into the backup location separately and preserve its relative path, or include it in an encrypted filesystem-level backup.

## Database restore

Restore only into a new, empty data directory. The restore command refuses to overwrite a database or SQLite sidecar file that already exists.

```bash
mkdir -m 700 -p "$HOME/.local/share/maxer-restore"
MAXER_DATA_DIR="$HOME/.local/share/maxer-restore" npm run db:restore -- "$HOME/Backups/maxer/maxer-YYYY-MM-DD-HHMMSS.sqlite"
```

Copy the matching `resumes/` directory into the restored data directory before starting Maxer. Then start the app with the same data directory:

```bash
MAXER_DATA_DIR="$HOME/.local/share/maxer-restore" npm start
```

Verify jobs, applications, notes, resumes, credentials, and linked account metadata. Do not point two running Maxer instances at the same database.

## Encrypted credential-vault backup

The Credential Vault page supports a separate encrypted JSON backup. The export includes the vault configuration, encrypted credential records, related account metadata, and encrypted browser-profile snapshots. It does not export plaintext passwords, recovery keys, cookies, or unencrypted browser state.

1. Unlock the vault and reauthenticate when prompted.
2. Use the vault's backup/export workflow and supply the recovery key.
3. Store the resulting `maxer-encrypted-vault-backup-*.json` file separately from the device and keep the recovery key separately.
4. Protect the backup as sensitive ciphertext; anyone with the backup and its recovery key can restore the vault.

To restore a vault backup, use a fresh workspace whose vault has not already been initialized, open the Credential Vault page, select the encrypted JSON file, and provide its recovery key. Restore requires an authenticated owner session and validates the encrypted payload and account/platform references before committing it. It will not overwrite an existing vault.

A database backup already contains the encrypted vault rows and can be restored as a whole. The separate encrypted vault export is useful when transferring the vault into a different, otherwise-empty workspace.

## Independent-database clusters

Each sharded node has its own SQLite database and data directory. Back up every node independently, including the coordinator. The coordinator database contains cluster membership, assignments, and leases; worker databases contain local source state, postings, and their federated mirrors. Public job records are synchronized, but applications, resumes, credentials, saved/hidden dispositions, and recommendation feedback are not federated.

Keep each node's encrypted vault backup and resume directory with that node's private backup set. A cluster restore requires restoring node databases and their associated files independently, preserving node IDs and cluster configuration, then verifying membership through the authenticated cluster status endpoint. See [distributed sharding](distributed-sharding.md).

## Verify

Run:

```bash
npm run test:backup-restore
```

The rehearsal creates an isolated workspace, takes an online database backup, changes data after the snapshot, restores to a clean directory, and verifies integrity, snapshot consistency, record persistence, file permissions, and overwrite protection. Periodically perform a real restore of an encrypted backup; a successful backup command alone does not prove recoverability.

Deleting a live file does not guarantee removal from filesystem snapshots, SSD remapping, or existing external backups. Use encrypted storage and a retention policy for all backup copies.
