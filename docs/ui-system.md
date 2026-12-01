# Maxer UI system

## Application shell

Authenticated pages use one desktop navigation rail and a compact mobile navigation bar. The desktop rail groups the primary work paths (Jobs, Career, Applications, Needs you, Documents, Sources) separately from management destinations. The command palette remains available from the shell on both layouts.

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

## Page workflow guidelines

- Put the primary task and the next meaningful action near the top of each page.
- Keep secondary controls in clearly named, collapsible sections; do not hide required safety/review actions.
- Use common page headings, button variants, cards, fields, empty states, and status badges.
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
