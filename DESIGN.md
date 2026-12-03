# Maxer visual design

## Committed world

**Professional career workbench.** This direction is pinned by the product brief: Maxer should feel like a professional desktop productivity application, not an AI dashboard. It helps one person organize real job opportunities, maintain a confirmed professional record, prepare evidence-backed documents, and manage application work locally.

The first surface is the **Jobs workspace**. It must immediately communicate where the user is, what can be acted on, how to narrow the job set, and how to inspect a specific opportunity. It is a working view, not a marketing dashboard.

## Visual system

- **Composition:** compact, persistent left navigation on desktop; a clear page header; a dense but readable working area; filters close to the results they control. On smaller screens, keep the same hierarchy and use the established mobile navigation.
- **Typography:** legible sans-serif for the interface, a distinct but restrained scale for page and section headings, readable body measure, tabular numerals for counts, money, dates, and statuses.
- **Palette:** neutral background and surfaces; deep ink for primary text; calm teal for the current location and primary action; muted text for secondary information; semantic green, amber, red, and blue only for real state.
- **Surfaces:** flat, restrained, and purposeful. Use a surface for an actual working region, not every field or paragraph. Prefer dividers, lists, tables, and grouped fields over nested cards.
- **Geometry:** consistent 8px control radius and 12px working-surface radius. No decorative gradients, glow, glass, or oversized pill badges.
- **Iconography:** one consistent functional symbol system. Icons must not replace accessible labels or be decorative substitutes for product information.

## Shared page patterns

1. **Workspace pages:** page title and concise description; primary action at the right; filters and views immediately above results; empty, loading, error, and populated states use the same structure.
2. **Record detail:** identity and current state first; high-value facts next; evidence and history close to the fact they explain; secondary metadata collapsed only when it is genuinely secondary.
3. **Document workspaces:** editor and realistic preview share the available space on desktop; document actions remain explicit; suggestions and provenance never obscure source content.
4. **Application preparation:** job context, readiness blockers, selected documents, evidence, and user-controlled actions remain visible and ordered; employer submission still requires its existing approval boundary.
5. **Settings:** grouped, predictable forms with clear labels, concise explanations, validation adjacent to fields, and destructive actions isolated from ordinary configuration.

## Interaction and accessibility

- All functions remain available by keyboard; focus remains visible and moves predictably after navigation and dialogs.
- Inputs retain associated labels, error text, and invalid state.
- Status text is never conveyed by colour alone.
- Contrast targets WCAG AA: 4.5:1 for normal text and 3:1 for large text and essential UI indicators.
- Reduced-motion preferences are respected; animation is functional, brief, and never required to understand state.
- Layouts reflow without horizontal page overflow at narrow viewport widths and remain usable at 200% text zoom.
- Data tables and dense lists retain meaningful headings and accessible row relationships.

## Product truth

The visual redesign does not imply new capabilities. A recognized ATS is not necessarily a verified submission adapter. Manual workflows remain manual. Unsupported local runtimes remain unavailable. A match score is not a prediction of hiring outcomes. Generated documents remain separate from the confirmed profile, and every factual claim must remain supported by profile evidence.
