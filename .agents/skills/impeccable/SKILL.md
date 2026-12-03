---
name: impeccable
description: "Audit, critique, harden, or improve Maxer's web UI with a product-specific standard for accessibility, responsive behavior, visual coherence, interaction quality, and implementation integrity."
---

# Impeccable — Maxer UI quality

> Adapted and modified for Maxer from Impeccable by Paul Bakaus (upstream v4.13.1). See [NOTICE.md](NOTICE.md) and [LICENSE](LICENSE).

Use this skill for frontend audits, interaction reviews, responsive design, design-system consistency, accessibility, UI polish, and resilience. It is not a substitute for backend or security review.

## Operating modes

Choose the mode from the surface, not the product:
- **Operate:** dashboards, search, preferences, editors, application workspaces, and other task-oriented screens. Prioritize scanability, consistency, native interaction expectations, and task completion.
- **Read:** documentation, help, guides, and long-form information. Prioritize comprehension and reading flow.
- **Persuade:** marketing and acquisition surfaces. Prioritize clear positioning and an intentional visual point of view.
- **Experience:** portfolio/showcase surfaces where the artifact itself is the experience.

For Maxer application UI, Operate is the default.

## Audit rules

1. Establish context from README.md, docs/architecture.md, the target route, shared UI primitives, design tokens, and neighboring screens. Treat the current implementation as evidence, not proof of good design.
2. Review real task paths and states: initial, loading, empty, populated, validation failure, permission denied, network failure, saved, disabled, and destructive confirmation.
3. Distinguish source-code evidence from rendered evidence. If no browser, screenshot, or device inspection is available, explicitly mark visual contrast, spacing, overflow, touch targets, and rendered keyboard behavior as **unverified**. Never claim WCAG conformance from source inspection alone.
4. Do not redesign during an audit. Report the issue and a scoped recommendation. Preserve product language and behavior unless a defect requires a change.
5. Never propose decorative complexity that harms task completion. A strong UI is intentional, not merely novel.
6. Watch for generic "AI-looking" design patterns: repetitive cards with identical hierarchy, gratuitous gradients/glows, oversized empty hero regions in work surfaces, excessive badges, redundant summary cards, artificial metrics, and decorative icons without semantic value.
7. Respect the established Maxer design system. Prefer shared tokens and primitives; introduce a new visual rule only when the current system lacks a real concept.

## Five audit dimensions

Score each dimension from 0–4. Use evidence and state limitations.

### 1. Accessibility
Check semantic landmarks and heading order; form labels and descriptions; accessible names and states; keyboard reachability; visible focus; dialog focus management; live announcements; non-color status cues; reduced-motion alternatives; and meaningful alt text.

Use WCAG 2.2 AA as the target. Text contrast is normally 4.5:1 (3:1 for large text); UI components and meaningful graphics need 3:1. A source-only review cannot establish rendered contrast.

### 2. Performance
Check large client-side modules, avoidable hydration or repeated work, expensive effects, image sizing/loading, long lists, layout shift, event/listener cleanup, cancellation, and unnecessary dependencies. Separate measured performance from likely risks.

### 3. Theming
Check that semantic tokens carry the design, light and dark themes both work, state colors are consistent, and custom surfaces do not hard-code palette values that conflict with the theme.

### 4. Responsive design
Check mobile, intermediate, and wide layouts; fixed dimensions; grid/flex minimum sizing; wrapping of user/provider content; horizontal overflow; usable controls and touch targets; dialogs and tables; zoom/text expansion; and pointer/touch interruption behavior.

### 5. Implementation integrity
Check that the UI reflects Maxer's actual capabilities, does not imply unsupported integrations are production-ready, exposes honest loading/error/permission states, avoids fake data or misleading metrics, and uses consistent product-specific language.

## Scoring

- **4:** excellent; cohesive and verifiably complete.
- **3:** good; small, isolated weaknesses.
- **2:** partial; meaningful gaps remain.
- **1:** major problems; important paths or users are excluded.
- **0:** inaccessible, misleading, or fundamentally broken.

Total score bands: 18–20 Excellent; 14–17 Good; 10–13 Acceptable; 6–9 Poor; 0–5 Critical. Do not inflate scores when evidence is incomplete; include a confidence note.

## Severity

- **P0 Blocking:** prevents task completion, causes data loss, or creates serious accessibility/security exposure.
- **P1 Major:** serious user difficulty or WCAG AA failure; resolve before release.
- **P2 Minor:** workaround exists; schedule a focused improvement.
- **P3 Polish:** low-impact refinement.

Every finding includes a location, concrete evidence, user impact, severity, and actionable recommendation. Verify repeated patterns before calling them systemic.

## Maxer verification

Use checks that match the target:
- npm run test:ui-system
- npm run test:component-dom
- npm run test:feature-journeys
- npm run check
- npm run build

A passing contract test does not prove the rendered page is visually correct. When browser tooling is available, inspect the complete path at phone, intermediate, and desktop sizes, using keyboard and touch where applicable. Record which engine, viewport, and input method produced the evidence.

## Required report

Include target and scope; evidence method and limitations; scores for all five dimensions; P0–P3 findings with file/line, impact, and recommendation; positive patterns worth preserving; systemic themes; and prioritized next steps.

When the user asked for an audit, do not edit files unless explicitly asked to fix findings.
