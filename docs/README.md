# Maxer documentation

This index is the maintained entry point for project documentation. Prefer improving an existing guide over creating a second document for the same workflow.

## Start here

- [Project overview and quick start](../README.md)
- [Contributing](../CONTRIBUTING.md)
- [Development environment and test commands](development.md)
- [Headless command-line interface](cli.md)
- [Testing strategy, suites, and coverage gaps](testing.md)
- [Environment and runtime configuration](configuration.md)
- [Architecture and runtime boundaries](architecture.md)
- [Security policy and vulnerability reporting](../SECURITY.md)
- [Security threat model](security/threat-model.md)

## Product guides

| Topic | Guide |
| --- | --- |
| First-run setup and profile onboarding | [First-run onboarding](first-run-onboarding.md) |
| Saved search/recommendation profiles and encrypted profile sync | [Personalization and workspace migration](workspace-migration.md) |
| Career assessment, occupational fit, and learning resources | [Find My Career](find-my-career.md) |
| Discovery matching and freshness | [Discovery intelligence](discovery-intelligence.md) |
| Labor-market indicators | [Labor-market insights](labor-market-insights.md) |
| Resume, CV, cover-letter, Resume Studio, and CV Studio workflows | [Resume and cover-letter workflows](resume-and-cover-letter-workflows.md) |
| Application preparation and browser assistance | [Application automation](application-automation.md) |
| Upcoming application dates, career tasks, personal events, and calendar export | [Coming Up planner](coming-up.md) |
| Offer terms, priorities, and negotiation planning | [Offer evaluation and negotiation](offer-evaluation.md) |
| Job shortlisting, reasoned decisions, and side-by-side comparison | [Job decisions](job-decisions.md) |
| Plugin packages, JavaScript SDK, and built-in starter gallery | [Plugin development](plugins.md) |
| Email, calendar subscriptions, networking, and provider adapters | [Ecosystem integrations](integrations-and-provider-coverage.md) |
| Local model setup and AI data controls | [Local AI](local-ai.md) |
| Shared visual design tokens and component contracts | [UI system](ui-system.md) |

## Source and operator guides

| Topic | Guide |
| --- | --- |
| Source permissions and provider review | [Source access review](source-access-review.md) |
| Ingestion, employer discovery, and mailbox imports | [Ingestion operations](ingestion-operations.md) |
| Live provider verification | [Live source verification](live-source-verification.md) |
| Independent-database clusters | [Distributed sharding](distributed-sharding.md) |
| Backup and restore | [Backup and restore](backup-restore.md) |
| Portable encrypted workspace migration | [Workspace migration](workspace-migration.md) |
| Database encryption | [Database at-rest encryption](security/database-at-rest-encryption.md) |
| Linux desktop keyring setup | [Linux keyring setup](security/linux-keyring-setup.md) |
| Bundled geographic reference data | [Offline geographic data](../data/README.md) |
| Optional GeoNames city dataset | [GeoNames setup](../data/GEONAMES.md) |

## Extension and release references

- [Chromium browser extension](../browser-extension/README.md)
- [Portable release launcher instructions](../release/README.txt)
- [Release channels and promotion policy](release-management.md)
- [Pre-release validation gates](pre-release-validation.md)
- [Code signing and notarization strategy](code-signing-and-notarization.md)
- [Resume tailoring quality evaluation](resume-tailoring-quality-evaluation.md)
- [Algorithm inventory and evaluation guidance](algorithm-audit.md)
- [Junkie form-analysis internals](../src/lib/server/junkie/README.md)
- [Security review triggers and residual risks](security/threat-model.md)

## Keeping docs current

Documentation should describe the behavior that exists today, not an old roadmap or an unverified capability. When changing a feature, update its topic guide, examples, configuration references, and links in this index in the same pull request.

The former root-level product specification mixed proposed milestones, historical implementation notes, and current behavior. It has been retired; use the architecture guide for system boundaries and the relevant feature guide for current workflow details. Source code and tests remain authoritative for implementation behavior.
