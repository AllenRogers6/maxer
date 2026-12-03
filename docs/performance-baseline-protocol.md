# End-to-end performance baseline protocol

Maxer has component-level performance regression coverage (including SQLite query-plan checks and a 50,000-posting ingestion/deduplication fixture). Those tests do not establish end-to-end launch, search, large-workspace, memory, or idle-resource budgets.

No release thresholds are declared by this document. Measure the supported minimum hardware first, then set budgets from repeatable results rather than from an arbitrary developer-machine run.

## Minimum supported hardware declaration

Before collecting release performance measurements, publish the minimum supported hardware profile in the product support requirements. Record its required CPU architecture/class, core count, RAM, storage type, OS version, and any GPU or local-AI restrictions. If that minimum profile has not been declared, performance acceptance remains blocked: do not treat the only available developer machine as the minimum by default. The baseline must be collected on hardware that actually meets the declared floor.

## Environment to record

- Release commit and Maxer version:
- OS and version:
- CPU model and power profile:
- RAM:
- Storage type and free space:
- Node and Electron versions:
- Database size and posting count:
- Local AI enabled/disabled; runtime/model:
- Connected browser profiles and running workers:
- Screen resolution and display scaling:
- Cold-cache or warm-cache condition:

Use a machine representing the minimum supported configuration. Also run on a typical developer/reviewer machine to identify large regressions that are hidden by high-end hardware. Do not compare results from different machines as if they were equivalent.

## Measurement protocol

For every scenario, perform at least 10 measured repetitions after one unmeasured warm-up. Separate cold-start runs (new process and cold app caches) from warm-start runs. Report median, p95, maximum, and sample count. Preserve raw measurements and the exact reproduction command.

| Scenario | Start | Stop / measure | Notes |
| --- | --- | --- | --- |
| Cold desktop startup | Launch packaged app after process exit and cold app cache | Main workspace is interactive; first usable content and primary controls are available | Exclude OS login and update download time; record migration time separately |
| Warm desktop startup | Launch after one completed run with warm app and OS caches | Same interactive-ready marker | Do not combine with cold-start data |
| Authenticated search | Submit a fixed local search against an initialized workspace | First usable result and completion of result hydration | Separate local DB/filter latency from external provider/network latency |
| Search failure path | Submit a fixed search with a deterministic unavailable/mock provider | Actionable error/status visible; UI remains responsive | Ensure the UI does not wait indefinitely |
| Large workspace | Open, filter, sort, select, and inspect a 50,000-posting fixture | Each interaction completes and UI stays responsive | Record DB size, pagination, query plans, and visible row count |
| Peak memory | Exercise startup, search, large workspace, resume preview/export, and local AI separately | Peak RSS and process tree during each workload | Include main app, worker, browser, and local inference process separately |
| Steady memory | Leave the app open after workload completion | RSS at 1, 5, 15, and 30 minutes | Note retained documents, PDF viewers, browser processes, and caches |
| Idle resources | Leave the app untouched for 15 minutes with no queue/search work | CPU, wakeups if available, RSS, active processes, and network activity | Run once with local AI off and once with it enabled but idle |

## Baseline record

Fill this table using measurements from the declared minimum supported hardware. The threshold column stays blank until the team has reviewed the baseline and accepted a target.

| Metric | Median | p95 | Maximum | Sample count | Accepted budget | Regression evidence |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Cold startup to interactive |  |  |  |  |  |  |
| Warm startup to interactive |  |  |  |  |  |  |
| Search to first usable result |  |  |  |  |  |  |
| Search completion |  |  |  |  |  |  |
| Large-workspace filter |  |  |  |  |  |  |
| Large-workspace detail open |  |  |  |  |  |  |
| Peak main-process RSS |  |  |  |  |  |  |
| Peak worker RSS |  |  |  |  |  |  |
| Steady-state RSS at 15 min |  |  |  |  |  |  |
| Idle CPU over 15 min |  |  |  |  |  |  |
| Idle process count |  |  |  |  |  |  |

## Acceptance and automation

1. Review the measurements and select explicit budgets for the minimum supported hardware.
2. Explain the user impact and trade-offs for each budget; do not use a single aggregate score.
3. Add deterministic CI-enforceable tests for DB/query regressions and reproducible launch/search benchmarks where the runner hardware is controlled.
4. Keep hardware-specific end-to-end results as release artifacts; only compare them to baselines from the same hardware class and test configuration.
5. Re-run after changes to the app shell, database schema/indexes, worker lifecycle, PDF rendering, search flow, or local-AI lifecycle.

Performance acceptance is **not complete** until the baseline is measured, budgets are approved, and repeated release-candidate results meet them. Existing DB and 50,000-posting tests are supporting component tests, not completion evidence.
