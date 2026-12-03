# Maxer UI system

The committed direction is defined in [`DESIGN.md`](../DESIGN.md): a professional career workbench with the Jobs workspace as the primary entry surface. `src/routes/workspace-redesign.css` is the final application-wide presentation layer; keep its rules semantic and aligned to runtime theme tokens. CSS import order in `src/routes/+layout.svelte` is deliberate: route/auth styles, token foundation, compatibility layer, shell offsets, motion preferences, then workbench presentation.

## Application shell

Authenticated pages use one compact desktop navigation rail and a bottom quick-navigation bar on touch layouts. The primary destinations are Jobs, Decisions, Find My Career, Applications, Needs you, Documents, Sources, and Preferences. Less frequently used destinations are grouped under Manage; plugin navigation entries appear only when the installed plugin has the required navigation permission. Desktop navigation is 256px wide and collapses to a 76px icon rail. The command palette remains available from the shell on both layouts.

The content shell owns the page width, spacing, typography, and responsive behavior. Individual pages should provide page-specific structure, not re-create the global shell.

Keep route-specific workflow panels inside their page content after the shared `PageHeader`. The global layout should own navigation, global announcements, and truly global overlays—not inject a page's metrics, bulk actions, or queue controls ahead of that page's heading. Use shared components where the workflow belongs, and avoid rendering a second summary row when the page already has overview metrics.

## Theme and first paint

`src/app.html` contains a synchronous bootstrap after the generated head and before the body. It reads `maxer-theme-v1`, resolves system color preference, computes the initial color tokens, and updates the browser theme-color metadata before the first page paint. If storage is blocked or its value is malformed, it falls back to the system appearance instead of briefly forcing light mode. `+layout.svelte` reapplies the same preferences after hydration and listens for local preference changes and cross-tab storage updates.

`src/lib/ui/theme.ts` is the source of truth for runtime theme tokens and available accent palettes. The app-template bootstrap mirrors the small set of theme calculations needed before hydration; keep the preset keys and values synchronized. The `theme-bootstrap.test.ts` test protects script order and preset coverage.

Static fallback values for `--mx-*` tokens are owned by `src/routes/design-system.css`. Runtime values come from `theme.ts`; `app.html` mirrors the runtime theme token names for the pre-hydration paint and must stay in parity. `theme-overrides.css` owns shell layout, responsive behavior, and compatibility styling only; do not redefine the token palette there or in `app.css`. The UI consistency tests compare runtime/bootstrap token names and guard this ownership boundary.

## Tokens

New UI should consume `--mx-*` tokens:

- Surfaces: `--mx-background`, `--mx-surface`, `--mx-surface-muted`, `--mx-surface-elevated`
- Text: `--mx-text`, `--mx-muted`
- Accent: `--mx-accent`, `--mx-accent-strong`, `--mx-accent-soft`, `--mx-accent-foreground`
- Borders and focus: `--mx-border`, `--mx-border-strong`, `--mx-focus`
- Status: `--mx-success`, `--mx-warning`, `--mx-danger`, `--mx-info` and their soft backgrounds
- Elevation: `--mx-shadow`, `--mx-shadow-soft`, `--mx-shadow-popover`

The theme runtime, pre-hydration bootstrap, and desktop preload emit only the canonical `--mx-*` token names. Do not add unprefixed compatibility aliases; update older styles to use the corresponding canonical token. The interface-preference reader retains a read-only fallback for the former `maxer-animations` key so existing installations keep their saved motion setting; new writes go only to `maxer-interface-preferences-v1`. Avoid hard-coded foreground/background colors except for user-authored document output, data visualization, and explicitly meaningful status/risk palettes.

Use semantic state tokens for ordinary application status chips and callouts, including their surface and border treatments. Hard-coded colors should not remain as light-theme defaults for success, warning, danger, or informational states. Preserve intentional user-selectable resume designs, category swatches, and progress cosmetics.

### Default token values

The default light palette uses contrast-adjusted runtime values for text, muted text, and boundaries. The values below match the initial static fallback; runtime values remain derived from the selected user theme:

| Token | Default | Intent |
|---|---|---|
| `--mx-accent` | `#0A786B` | Teal brand accent |
| `--mx-background` | `#F3F6F4` | Application canvas |
| `--mx-surface` | `#FFFFFF` | Main working surface |
| `--mx-surface-muted` | `#EDF2EF` | Quiet secondary surface |
| `--mx-text` | `#172B25` | Primary text |
| `--mx-muted` | `#53675F` | Secondary text |
| `--mx-border` | `#828884` | Contrast-adjusted standard boundary |
| `--mx-focus` | Theme-derived | Keyboard focus |

The base spacing scale is 4, 8, 12, 16, 20, 24, 32, and 40px (`--mx-space-1` through `--mx-space-10`). Standard radii are 4px (`--mx-radius-xs`), 8px (`--mx-radius-control`), 12px (`--mx-radius-card`), and 14px (`--mx-radius-dialog`). Standard motion durations are 140ms, 190ms, and 280ms. Prefer these tokens over new literal values.

Typography uses the Inter/system sans-serif stack for interface text and a system monospace stack for code and identifiers. Follow the existing heading, body, and metadata scale before introducing a new size. The available accent presets are Teal, Ocean, Forest, Violet, Rose, Cobalt, Mint, Amber, Coral, Plum, Graphite, Ruby, and Custom.

### Component and layout contracts

- Use a 44px minimum interactive target for primary controls where the layout permits.
- Use the shared focus-visible indicator; do not remove keyboard outlines.
- Inputs, selects, buttons, dialogs, disclosures, empty states, status badges, and tables should use shared primitives and semantic tokens.
- Put wide tables in shared horizontal-scroll containers and preserve row/header relationships on mobile.
- Use borders for most panel boundaries. Elevation is reserved for overlays and genuinely raised surfaces.
- Keep route-specific styles scoped to the page or component. Promote a style to the shared foundation only when it expresses a repeated product-wide pattern.
- For new component surfaces, use token-based styling rather than copying literal colors, radii, or shadows:

```css
.feature-panel {
  padding: var(--mx-space-4);
  border: var(--mx-border-width) solid var(--mx-border);
  border-radius: var(--mx-radius-card);
  background: var(--mx-surface);
  color: var(--mx-text);
}
```

Keep reduced-motion behavior intact. Motion should explain an interaction or state change, not decorate a static page. Review loading, empty, error, disabled, and success states alongside the normal state.

## Visual direction

Maxer is a focused desktop productivity application, not an AI chat surface or promotional dashboard. The default treatment should be quiet, information-dense, and task-oriented:

- Prefer aligned lists, tables, labeled fields, and clear section headings over wrapping each small piece of information in a separate card.
- Use cards only when content is a distinct workspace, comparison, or actionable group. Avoid nested cards and repeated summary panels.
- Reserve accent color for primary actions, current selection, and meaningful emphasis. Use semantic status tokens for actual state, not decoration.
- Avoid decorative gradients, glow effects, sparkle motifs, oversized empty hero areas, and generic AI copy. AI-assisted actions should be labeled by what they do, not by decorative AI branding.
- Use the shared radius scale (--mx-radius-xs, --mx-radius-control, --mx-radius-card, --mx-radius-dialog) rather than inventing route-specific corner radii.
- Keep typography hierarchy compact and consistent. Page titles establish context; section titles and field labels should not compete with them.
- Make empty, loading, success, warning, and error states explain the next action in plain language.

## Page workflow guidelines

- Put the primary task and the next meaningful action near the top of each page.
- Keep secondary controls in clearly named, collapsible sections; do not hide required safety/review actions.
- Prefer shared page headings, button variants, fields, list/table patterns, empty states, and status badges; add a card only when it improves grouping.
- Keep job discovery, career exploration, application work, and document editing as distinct flows, but make their transitions explicit.
- Design mobile layouts around the most common actions and preserve 44px interaction targets.
- Respect reduced-motion settings and never rely on color alone for status.

## Interaction patterns

- Use the shared `PageHeader` for route titles, descriptions, and primary page actions. Keep navigation shortcuts close to the workflow they serve.
- Section shortcuts must target an element that exists in the current state. For conditional sections, hide unavailable shortcuts or provide a stable anchor near the corresponding next action.
- Use the shared `Dialog` for destructive or consequential confirmation. Do not use browser-native `confirm()`, `prompt()`, or `alert()`; dialogs should explain what changes, what remains untouched, and expose a clear cancel action.
- After successful mutations, refresh data in place with SvelteKit invalidation or update the local state. Reserve full-page navigation for authentication transitions and actions that genuinely require a fresh document.
- Keep distinct permission layers visible. Adding a source is not approval, enabling a feed is not employer submission permission, and preparing an application is not consent to submit it.
- Keep empty, loading, success, and error feedback near the control that initiated the action. Disable duplicate submissions while an operation is pending and preserve user-entered form state when the operation fails.

## UI review checklist

When changing a route, check light, dark, and at least one non-default accent theme; inspect initial load before and after hydration; test narrow mobile and wide desktop layouts; check disabled, error, warning, empty, and loading states; and verify keyboard focus and text contrast. Prefer semantic tokens over adding route-specific dark-mode exceptions.
