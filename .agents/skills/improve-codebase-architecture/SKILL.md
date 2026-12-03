---
name: improve-codebase-architecture
description: "Find high-leverage architecture deepening opportunities in Maxer, present evidence-backed before/after options, and wait for a selected candidate before proposing an implementation."
---

# Improve Codebase Architecture

Surface architectural friction and propose **deepening opportunities**: changes that make a module's interface smaller and its implementation more capable, cohesive, and locally testable. The goal is testability and agent/human navigability, not refactoring for appearance.

Read references/architecture-vocabulary.md before writing findings and HTML-REPORT.md for the report structure.

## 1. Scope before scanning

Prefer evidence from recent change history and repeated maintenance hotspots. Start with recent commits and recurring changed paths; largest/highest-churn source files; modules repeatedly split into sibling helpers; routes and UI files coordinating multiple domains; and tests around high-risk workflows.

Read the repository architecture guide, domain documentation, security guidance, glossary, and relevant ADRs first. Do not invent a glossary or re-litigate decisions recorded in ADRs. If no glossary or ADRs exist, state that fact.

## 2. Explore

Explore organically. Look for:
- **shallow modules** whose interface is almost as complex as their implementation;
- a concept that requires reading too many modules to understand one behavior;
- logic that crosses seams or has the wrong owner;
- helpers extracted for testability while real failure modes remain in callers;
- tests that cannot exercise important behavior through the natural interface;
- state transitions split across non-atomic writes;
- repeated provider-/feature-specific branches that belong in a typed adapter or owning module.

Apply the **deletion test**: would deleting the suspected module concentrate complexity in a clearer owner, or merely move complexity elsewhere? Do not deepen a module unless the proposed seam earns its cost.

Use the vocabulary reference precisely. Do not substitute vague terms such as "cleaner" or "more modular" for a concrete locality/leverage explanation.

## 3. Present candidates, not interfaces

Do not design an interface or write implementation code yet. Present a small number of high-conviction candidates.

Each candidate includes files/modules involved; current friction supported by code evidence; proposed deepening in plain language; locality and leverage benefits; tests that become simpler or stronger; a before/after diagram; recommendation strength (Strong, Worth exploring, Speculative); and any ADR conflict, clearly identified.

Do not suggest generic microservice extraction, broad rewrites, or speculative abstraction frameworks.

## 4. Report and handoff

Create a self-contained HTML report following HTML-REPORT.md, preferably in the OS temp directory rather than the repository. If file or browser tooling is unavailable, provide an equivalent Markdown report and state the limitation. When sub-agents are unavailable, conduct a single-context audit and label it; do not claim independent review.

End by asking which candidate the user wants to explore. After selection, work through constraints, domain terms, invariants, and tests before choosing an interface. Record durable domain decisions in a glossary or ADR when the project uses those artifacts.
