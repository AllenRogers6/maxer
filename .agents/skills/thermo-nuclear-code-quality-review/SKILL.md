---
name: thermo-nuclear-code-quality-review
description: "Run an unusually strict maintainability audit focused on abstraction quality, branching growth, oversized modules, ownership, state transitions, types, and avoidable complexity."
---

# Thermo-Nuclear Code Quality Review

Run a deep maintainability review. Preserve behavior while identifying where complexity can be deleted, concentrated, or given a clearer owner. Passing tests are necessary evidence, not an approval criterion.

This is a review skill: report findings first. Do not refactor during the audit unless the user separately authorizes fixes.

## Review order

1. Structural regressions introduced by recent changes.
2. Wrong-owner logic and modules with weak cohesion.
3. Branching growth, ad-hoc flags, nullable modes, and special cases.
4. Weak abstractions: pass-through modules, identity wrappers, premature generic mechanisms, and indirection without reduced cognitive load.
5. Loose type contracts, broad casts, optionality, and unvalidated data.
6. Non-atomic state transitions, recoverability, and idempotency.
7. Duplicated canonical behavior and file-size/decomposition concerns.
8. Smaller maintainability issues only after higher-impact findings.

## Required questions

- Can the same behavior be expressed with fewer concepts or branches?
- Does each module own the state and invariants it changes?
- Does an extracted helper make the real call path easier to reason about?
- Does a new seam correspond to a real substitution or testing need?
- Are state transitions explicit, atomic where required, recoverable, and tested?
- Are types making invariants visible, or hiding them behind optional fields and casts?
- Did a file cross 1,000 lines without a strong reason?
- Is there duplicated behavior that should have one canonical owner?
- Does secret, resume, vault, browser, or AI-provider handling preserve the repository trust model?

## Repository-specific constraints

Follow AGENTS.md, SECURITY.md, docs/security/threat-model.md, and docs/architecture.md. In particular:
- Maxer is local-first and loopback-only; do not suggest hosted multi-user assumptions.
- Keep job-feed permissions separate from employer-site sign-in, autofill, attachment, screening, and submission permissions.
- Require fresh user approval for application submission.
- Treat provider, employer, plugin, imported-file, and AI-generated data as untrusted.
- Do not weaken SSRF checks, source policy, browser host checks, secret handling, or local inference isolation.
- Respect migration history; schema changes require new numbered migrations.
- Do not mistake a recognized provider/ATS for a supported production workflow.

## Evidence standard

For each finding, include severity (Critical / High / Medium / Low); exact file and line/range when available; the observed behavior or code structure; why it creates maintenance, correctness, recovery, or security risk; the smallest behavior-preserving remedy; and tests or evidence needed to validate the remedy.

Prefer a few high-confidence findings over style nits. Distinguish proven defects from architectural opportunities. If source access is incomplete or a path was not inspected, say so.

## Approval bar

Do not approve merely because the build and tests pass. Withhold approval when there is a serious structural regression, wrong-owner logic, unnecessary branching or duplicated invariant handling, obvious indirection that increases complexity, unjustified growth beyond 1,000 lines, type contracts that conceal invalid states, unsafe/non-atomic state transitions, or secret/personal-data handling that violates Maxer's trust model.

## Output

Produce scope and evidence method; top structural findings; missed simplification opportunities; type/state/security observations; positive architectural decisions to preserve; a priority-ordered remediation plan; and a clear verdict (approve, approve with follow-up, or do not approve).

Do not claim runtime verification that was not performed.
