import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const styles = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const designSystem = styles('../../routes/design-system.css');
const motionSystem = styles('../../routes/motion-system.css');
const workspaceRedesign = styles('../../routes/workspace-redesign.css');
const themeOverrides = styles('../../routes/theme-overrides.css');
const shellLayout = styles('../../routes/shell-layout.css');
const appStyles = styles('../../routes/app.css');
const layout = styles('../../routes/+layout.svelte');
const themeTokens = styles('./theme.ts');
const progressPage = styles('../../routes/progress/+page.svelte');


describe('shared design-system contracts', () => {
  it('does not globally replace each component transition with transform-only transitions', () => {
    expect(designSystem).not.toContain('transition-property: transform, opacity !important');
  });

  it('provides a single reduced-motion safety policy and an explicit motion-off override', () => {
    expect(designSystem).toContain('@media (prefers-reduced-motion: reduce)');
    expect(motionSystem).toContain('html[data-motion="off"] *');
    expect(designSystem).not.toContain('html[data-motion="on"] *');
  });

  it('keeps collapsed navigation and content width synchronized before hydration', () => {
    expect(themeOverrides).toContain('html[data-sidebar-collapsed="true"] .global-nav');
    expect(shellLayout).toContain('html[data-sidebar-collapsed="true"] body:has(.global-nav)');
  });

  it('keeps the shared visual foundation restrained and surface-led', () => {
    expect(designSystem).toContain('--mx-radius-control: 8px;');
    expect(designSystem).toContain('--mx-radius-card: 12px;');
    expect(designSystem).toContain('--mx-radius-dialog: 14px;');
    expect(designSystem).not.toContain('border-radius: 20px;');
    expect(appStyles).not.toContain('radial-gradient(');
    expect(themeTokens).toContain("'--mx-gradient-surface': selected.surfaceMuted");
  });

  it('provides responsive, theme-aware table containers', () => {
    expect(designSystem).toContain('.table-scroll');
    expect(designSystem).toContain('.career-compare-scroll');
    expect(designSystem).toContain('overscroll-behavior-x: contain');
  });

  it('uses shared focus and disabled-state tokens', () => {
    expect(designSystem).toContain(':focus-visible');
    expect(designSystem).toContain('var(--mx-focus)');
    expect(designSystem).toContain('button:disabled');
  });

  it('keeps global headings, labels, and control resets out of route CSS', () => {
    expect(appStyles).not.toMatch(/^h1, h2, h3, p\s*\{/m);
    expect(appStyles).not.toMatch(/^label\s*\{/m);
    expect(appStyles).not.toMatch(/^input, select, textarea\s*\{/m);
    expect(designSystem).toContain('label { display: grid;');
    expect(designSystem).toContain('input:not([type=checkbox]):not([type=radio]), select, textarea');
    expect(designSystem).toContain('h1, h2, h3, p { margin-top: 0; }');
  });

  it('loads CSS in a documented page → foundation → compatibility → shell order', () => {
    const pageStyles = layout.indexOf("import './app.css'");
    const foundation = layout.indexOf("import './design-system.css'");
    const compatibility = layout.indexOf("import './theme-overrides.css'");
    const shell = layout.indexOf("import './shell-layout.css'");
    const motion = layout.indexOf("import './motion-system.css'");
    const workspace = layout.indexOf("import './workspace-redesign.css'");

    expect(pageStyles).toBeGreaterThan(-1);
    expect(pageStyles).toBeLessThan(foundation);
    expect(foundation).toBeLessThan(compatibility);
    expect(compatibility).toBeLessThan(shell);
    expect(shell).toBeLessThan(motion);
    expect(motion).toBeLessThan(workspace);
    expect(workspaceRedesign).toContain('Professional career workbench');
    expect(workspaceRedesign).toContain('header.global-nav');
    expect(workspaceRedesign).toContain('.content .job-list > .job-card');
    expect(workspaceRedesign).toContain('@media (prefers-reduced-motion: reduce)');
    expect(appStyles).toContain('Route-specific and authentication styling only');
    expect(designSystem).toContain('Global tokens, native-control resets');
    expect(themeOverrides).toContain('Compatibility layer for route-level classes');
    expect(shellLayout).toContain('Only offsets the main workspace');
  });

  it('keeps Progress hero and exported rank card on the active theme', () => {
    expect(progressPage).toContain("getComputedStyle(document.documentElement)");
    for (const token of ['--mx-background', '--mx-surface', '--mx-text', '--mx-muted', '--mx-accent-strong', '--mx-border']) {
      expect(progressPage).toContain(token);
    }
    expect(progressPage).toContain('background: var(--mx-surface);');
    expect(progressPage).not.toContain("background: '#0e272b'");
  });
});
