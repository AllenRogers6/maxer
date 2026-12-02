# Changelog

All notable changes to Maxer are documented here. Entries describe user-visible changes; security fixes and migration notes are called out explicitly.

This project follows the principles of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and uses semantic versioning where practical.

## [Unreleased]

### Fixed
- Corrected the Svelte conditional structure for application document selection so the Applications page can compile.
- Restored the local AI model-catalog lookup used by hardware-based model recommendations. Added a guarded lookup that fails with a clear error if a catalog ID is missing.

### Changed
- Added end-user installation instructions for the currently published portable release formats to the README.

### Release readiness
- Cross-platform release builds, installer packaging, security review, performance profiling, UI review, and full regression verification are still pending. Do not treat this unreleased section as evidence that a production release has passed validation.
