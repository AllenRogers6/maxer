# Native install and upgrade acceptance

This checklist is for signed, release-candidate native packages. Source builds, unsigned development packages, and an artifact that merely compiles are not install/upgrade acceptance.

## Required release artifacts

Record the exact version, commit, build workflow, package hash, signature identity, signing result, notarization result where applicable, and download source for each operating system. Keep signing secrets only in a protected CI secret store.

## Windows

- [ ] Install the signed package on a clean supported Windows machine under a standard user account.
- [ ] Verify the Authenticode publisher, timestamp, package hash, SmartScreen behavior, and installer integrity.
- [ ] Complete first-run setup, local database creation, login, and a representative workspace workflow.
- [ ] Upgrade an existing installation from the immediately preceding supported release.
- [ ] Upgrade from the oldest still-supported migration baseline.
- [ ] Confirm user data, SQLCipher access, Vault state, settings, browser profiles, documents, and resume files survive.
- [ ] Confirm worker processes shut down/restart correctly and no stale process holds the database lock.
- [ ] Verify uninstall behavior and clearly document whether user data is retained or deleted; test both supported choices.
- [ ] Restore a verified backup after upgrade and confirm that the restored workspace can open.

## macOS

- [ ] Install the Developer ID-signed and notarized package on a clean supported macOS machine.
- [ ] Verify the Developer ID identity, notarization ticket/staple, Gatekeeper assessment, and package hash.
- [ ] Complete first-run setup and a representative workspace workflow.
- [ ] Upgrade an existing installation from the immediately preceding supported release and the oldest supported migration baseline.
- [ ] Confirm data, Vault, settings, browser profiles, documents, and resume files remain accessible.
- [ ] Verify permissions, keychain access, background worker shutdown/restart, and database lock recovery.
- [ ] Verify uninstall behavior and documented data-retention behavior.
- [ ] Restore an encrypted backup and open the restored workspace.

## Linux

- [ ] Install the release package on each supported distribution family and minimum supported version.
- [ ] Verify package signature/hash, desktop integration, launcher, file permissions, keyring integration, and native dependencies.
- [ ] Complete first-run setup and a representative workspace workflow.
- [ ] Upgrade from the immediately preceding supported release and oldest supported migration baseline.
- [ ] Confirm database, Vault, settings, browser profiles, documents, and resume files survive.
- [ ] Verify clean shutdown, worker lifecycle, and recovery from an interrupted upgrade.
- [ ] Verify uninstall behavior and documented data-retention behavior.
- [ ] Restore an encrypted backup and open the restored workspace.

## Sign-off record

| Platform | OS version and hardware | Package/version/hash | Signature / notarization | Clean install | Upgrade | Data preservation | Restore | Reviewer/date |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Windows |  |  |  |  |  |  |  |  |
| macOS |  |  |  |  |  |  |  |  |
| Linux |  |  |  |  |  |  |  |  |

Any failed data migration, damaged database, lost user file, Vault/keychain failure, or package identity mismatch blocks release. Record the affected source/destination versions and a sanitized diagnostic log; do not include database keys, credentials, or user resumes.

Native install/upgrade acceptance remains **open** until all required target OS/version combinations have actual signed artifacts tested on real target machines.
