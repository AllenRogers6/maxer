# Repository agent skills

Read the relevant `SKILL.md` before conducting the corresponding review or making changes. Supporting skills are dependencies and should be loaded when the parent skill instructs.

| Skill | Use it for | Entry point |
| --- | --- | --- |
| Impeccable 4.13.1 | Full frontend design, critique, audits, polish, commands, detector hooks, and rendered verification | impeccable/SKILL.md |
| Improve Codebase Architecture | Repository architecture survey, deepening candidates, visual HTML reports, and follow-up grilling | improve-codebase-architecture/SKILL.md |
| Codebase Design (dependency) | Shared module/interface/depth/seam/adapter/leverage/locality vocabulary and design-it-twice workflow | codebase-design/SKILL.md |
| Grilling (dependency) | Decision-tree interview for a selected architecture candidate | grilling/SKILL.md |
| Domain Modeling (dependency) | Update domain language and record durable architectural decisions | domain-modeling/SKILL.md |
| Thermo-Nuclear Code Quality Review | Strict maintainability review and code-judo simplification audit | thermo-nuclear-code-quality-review/SKILL.md |

## Provenance and licensing

- **Impeccable:** copied from [pbakaus/impeccable](https://github.com/pbakaus/impeccable), skill release `skill-v4.13.1` (commit `e5ef4aaf7ad6b7f6f2b2bf8032d5bedb3ec8fda7`), Apache-2.0. The complete skill references, agent definitions, launcher scripts, detector/browser assets, font data, LICENSE, and NOTICE are included under `impeccable/`. The launcher may download its self-contained engine on first execution; it has not been run as part of this installation.
- **Improve Codebase Architecture and dependencies:** copied from [mattpocock/skills](https://github.com/mattpocock/skills), MIT. The architecture skill has a small Maxer compatibility note: read `CONTEXT.md` if present, otherwise `GLOSSARY.md`; do not invent missing domain language. Source license is included with the architecture skill.
- **Thermo-Nuclear Code Quality Review:** copied from [cursor/plugins](https://github.com/cursor/plugins/tree/main/cursor-team-kit/skills/thermo-nuclear-code-quality-review), Cursor Team Kit, MIT. The original `disable-model-invocation: true` metadata is preserved, so it is intentionally user-invoked only. Source license is included.

## Host capability notes

- These are repository-local agent skills; a compatible coding agent must load the selected `SKILL.md` and honor its metadata.
- Impeccable's launcher and browser assets are present. The actual shot/audit commands still require a compatible local runtime and browser. Never claim rendered verification unless screenshots were captured and inspected.
- Improve Codebase Architecture calls for a fresh-context sub-agent. When the host has no sub-agent facility, perform a single-context review and say so; do not claim independent review.
- Thermo-Nuclear Code Quality Review is read-only by default: report findings first, and do not make refactors as part of the audit.
