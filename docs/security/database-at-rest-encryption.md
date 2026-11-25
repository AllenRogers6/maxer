# Database at-rest encryption decision

Status: not implemented. Maxer currently uses the standard SQLite build through `better-sqlite3`; the credential vault encrypts selected records, not the entire database.

## Why SQLCipher is deferred

Whole-database encryption is a native-storage change, not a pragma. It must cover the primary database, WAL, shared-memory and journal files, temporary databases, FTS5 virtual tables and shadow tables, migrations, compaction, backup, export, and restore. It also changes the native SQLite binary and has to be validated in both the packaged Electron application and the server/web runtime.

A partial implementation that encrypts only the main database file or stores the key beside the database would create false security. Replacing the native driver without verifying FTS5 behavior, extension availability, SQLite pragmas, integrity checks, and packaged native ABI compatibility would risk data loss.

## Proposed architecture

1. Add a database-key provider abstraction with a random 256-bit database key and explicit key version metadata.
2. Electron desktop: wrap the database key using Electron `safeStorage` and store only the wrapped value in an application-private key file. Fail closed when the OS-backed storage provider reports that encryption is unavailable; never silently fall back to plaintext storage.
3. Non-Electron/server deployment: require a separately provisioned secret from the deployment's secret manager or environment. Do not reuse a user password or store the key in the database.
4. Use a SQLCipher-compatible native SQLite driver whose FTS5 build and ABI are verified for each supported platform.
5. Apply the key before schema access, migrations, FTS initialization, or queries. Ensure WAL and temporary files use SQLCipher-supported encryption.
6. Encrypt database backups through the SQLCipher backup API or an authenticated encrypted export. Restore into a temporary database, run `PRAGMA integrity_check`, verify FTS tables and row counts, then atomically replace the live database.
7. Provide an explicit migration path from plaintext SQLite: close all connections, take a private encrypted backup of the original, export/import through the SQLCipher API, validate integrity and FTS, then switch only after verification. Keep rollback backup until user-confirmed success.

## Required compatibility tests

- FTS5 creation, MATCH queries, tokenizer behavior, optimize/rebuild, and shadow-table persistence.
- WAL checkpoint, process crash/reopen, concurrent readers/writers, and busy timeout.
- SQLCipher integrity checks, encrypted backup, wrong-key rejection, restore, and key rotation.
- Schema migrations on encrypted databases and rollback after an injected migration failure.
- Electron packaging and native module compatibility on Linux, macOS, and Windows.
- Verification that no plaintext database, WAL, SHM, temporary, or backup copy remains after migration.

Full-database encryption should not be advertised until this matrix passes on every supported target.
