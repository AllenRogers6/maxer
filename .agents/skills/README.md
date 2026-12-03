# Repository agent skills

Read the relevant `SKILL.md` before conducting the corresponding review or making changes. Supporting skills are dependencies and should be loaded when the parent skill instructs.

| Skill | Use it for | Entry point |
| --- | --- | --- |
| Impeccable 4.13.1 | Full frontend design, critique, audits, polish, commands, detector hooks, and rendered verification | impeccable/SKILL.md |
| Improve Codebase Architecture | Architecture exploration, deepening candidates, visual HTML reports, and follow-up grilling | improve-codebase-architecture/SKILL.md |
| Codebase Design (dependency) | Shared module/interface/depth/seam/adapter/leverage/locality vocabulary and design-it-twice workflow | codebase-design/SKILL.md |
| Grilling (dependency) | Decision-tree interview for a selected architecture candidate | grilling/SKILL.md |
| Domain Modeling (dependency) | Maintain the project's `CONTEXT.md` domain language and record durable decisions | domain-modeling/SKILL.md |
| Thermo-Nuclear Code Quality Review | Strict maintainability review and code-judo simplification audit; explicit invocation only | thermo-nuclear-code-quality-review/SKILL.md |

## Provenance and licensing

- **Impeccable:** official [`skill-v4.13.1` release](https://github.com/pbakaus/impeccable/tree/skill-v4.13.1), Apache-2.0. All 69 files under `impeccable/` match the upstream release tree, including the original skill, references, agent definitions, launcher scripts, browser assets, bundled font data, LICENSE, and attribution notice.
- **Improve Codebase Architecture:** installed from the project-owner-supplied skill definition. Its HTML report scaffold and supporting `codebase-design`, `grilling`, and `domain-modeling` materials are based on [mattpocock/skills](https://github.com/mattpocock/skills), MIT; the license is retained in this folder. The domain-modeling adaptation uses `CONTEXT.md` and `CONTEXT-FORMAT.md`, not the source toolkit's `GLOSSARY.md` convention.
- **Thermo-Nuclear Code Quality Review:** the full project-requested skill text is installed, including `disable-model-invocation: true`; its OpenAI agent metadata also disables implicit invocation. The local license file is retained with the skill; verify upstream licensing before redistributing this third-party material outside the project.

## Host capability notes

- These are repository-local agent skills; a compatible coding agent must load the selected `SKILL.md` and honor its metadata.
- Impeccable's launcher and browser assets are present. Its shot/audit commands still require a compatible local runtime and browser. Never claim rendered verification unless screenshots were captured and inspected.
- Improve Codebase Architecture calls for a fresh-context sub-agent. When the host has no sub-agent facility, perform a single-context review and say so; do not claim independent review.
- The architecture skill's follow-up flow uses the installed `grilling` and `domain-modeling` dependencies.
