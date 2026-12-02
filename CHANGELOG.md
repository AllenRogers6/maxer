# Changelog

All notable changes to Maxer are documented here. Entries describe user-visible changes; security fixes and migration notes are called out explicitly.

This project follows the principles of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and uses semantic versioning where practical.

## [Unreleased]

### Fixed
- Corrected the Svelte conditional structure for application document selection so the Applications page can compile.
- Restored the local AI model-catalog lookup used by hardware-based model recommendations. Added a guarded lookup that fails with a clear error if a catalog ID is missing.

### Changed
- Documented native installer and portable archive installation paths in the README and desktop guide.
- Configured release builds to publish native Windows, Linux, and macOS installers alongside portable archives, with SHA-256 checksums.

### Release readiness
- Native installer builds and install/launch checks on each target OS and architecture remain pending. Performance profiling and final release verification also remain outstanding. The release workflow does not configure code signing or macOS notarization. Do not treat this unreleased section as evidence that a production release has passed validation.
