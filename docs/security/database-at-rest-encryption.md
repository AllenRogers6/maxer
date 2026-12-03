# Database at-rest encryption

Status: implementation and automated test coverage added; native-driver, migration, packaging, backup/restore, and release-matrix verification remain release gates.

Maxer uses `better-sqlite3-multiple-ciphers` with the SQLCipher-compatible AES-256 cipher configuration. Production connections set the cipher and key before accessing the schema. The database, WAL, and rollback journals are encrypted by the database driver. FTS5 remains part of the encrypted database. SQLite temporary storage is configured for memory.

## Key management

- Electron desktop creates a random 256-bit database key and wraps it using Electron's asynchronous `safeStorage` API.
- The wrapped key is stored as `database-key.enc` in the private Maxer data directory. The clear key is not stored in SQLite or the filesystem.
- On Linux, desktop startup rejects the `basic_text` and `unknown` safeStorage backends. A working Secret Service or KWallet provider is required.
- Non-Electron/server deployments must supply `MAXER_DATABASE_KEY` as 64 hexadecimal characters from their deployment secret manager. Production database startup fails closed if the key is absent or malformed.
- A database whose key file is missing or cannot be decrypted is not automatically re-keyed. Restore the matching wrapped key or a verified database/key backup.
- The key is held in process memory while the database is open. This does not protect against malware or another process running with the same OS account, privileged administrators, or memory inspection.

## Migration and backup

When an existing plaintext SQLite database is opened by the desktop with a newly provisioned key, the migration path checkpoints the WAL, verifies integrity, creates an encrypted pre-migration backup, configures the SQLCipher-compatible cipher, and rekeys the existing database. Migration backups are private and retained under the data directory.

For server deployments, `npm run db:backup -- /absolute/path/to/backup.sqlite` and `npm run db:restore -- /absolute/path/to/backup.sqlite` require the same `MAXER_DATABASE_KEY` (64 hexadecimal characters) from the deployment secret manager. Backups are created in the destination directory through the SQLite backup API, verified by reopening and running integrity checks, and stored with mode `0600` where POSIX permissions apply. Restore refuses to overwrite a live database and requires a fresh target data directory.

For Electron desktop installations, use `Maxer --db-backup /absolute/path/to/backup.sqlite` and `Maxer --db-restore /absolute/path/to/backup.sqlite`. The desktop main process retrieves the key through OS-backed `safeStorage` and passes it only to the one-shot maintenance process. Desktop backups include a `.key.enc` sidecar containing the OS-wrapped key envelope. That sidecar is bound to the same OS account/keyring; it is not a portable recovery key. Restore the database and sidecar on the same machine and OS account, and use a fresh `MAXER_DATA_DIR` for restore. To move a complete workspace to another device, use the passphrase-protected portable transfer described in [workspace migration](../workspace-migration.md). It creates an encrypted database/files package and re-keys the imported database with the destination device's OS-backed key; it does not copy the source sidecar.

The application does not put its database key in user exports. Do not send database backups or wrapped key sidecars to third parties. Keep at least one separately protected backup of the deployment key or desktop OS account recovery material.

## Verification gates

The automated suite includes encrypted reopen, wrong-key rejection, FTS5 queries, WAL checkpointing, optimization, and an encrypted backup/restore rehearsal. These tests must pass in CI before the implementation can be considered verified. Release sign-off still requires running the checks on every packaged target (Linux x64/arm64, macOS x64/arm64, Windows x64/arm64), validating the native Electron/Node ABI, injecting interrupted migrations and restores, confirming no plaintext DB/WAL/SHM/temp copies remain, and checking SQLCipher page integrity.

Full-database encryption must not be represented as independently audited. An independent assessment is still outstanding.
