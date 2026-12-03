# Changelog

All notable changes to Maxer are documented here. Entries describe user-visible changes; security fixes and migration notes are called out explicitly.

This project follows the principles of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and uses semantic versioning where practical.

## [Unreleased]

## [0.1.0-beta.1] - 2026-12-03

### Fixed
- Corrected the Svelte conditional structure for application document selection so the Applications page can compile.
- Restored the local AI model-catalog lookup used by hardware-based model recommendations. Added a guarded lookup that fails with a clear error if a catalog ID is missing.

### Changed
- Documented native installer and portable archive installation paths in the README and desktop guide.
- Configured release builds to publish native Windows, Linux, and macOS installers alongside portable archives, with SHA-256 checksums.

### Release readiness
- Added an explicit development, beta, release-candidate, and stable promotion policy. Prerelease tags publish as prereleases; only unsuffixed SemVer tags publish as latest stable releases.
- The release workflow validates supported tag formats and separates prerelease publication from stable publication. Its quality gate now runs the full local check suite, ATS hermetic tests, API security tests, desktop tests, and a high-severity dependency audit, and attaches a CycloneDX SBOM. This configures the release process; it does not represent completed human, accessibility, performance, independent security, signing, notarization, or native install/upgrade acceptance.
