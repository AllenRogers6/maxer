import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const styles = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const designSystem = styles('../../routes/design-system.css');
const themeOverrides = styles('../../routes/theme-overrides.css');
const shellLayout = styles('../../routes/shell-layout.css');

describe('shared design-system contracts', () => {
  it('does not globally replace each component transition with transform-only transitions', () => {
    expect(designSystem).not.toContain('transition-property: transform, opacity !important');
  });

  it('provides a single reduced-motion safety policy and an explicit motion-off override', () => {
    expect(designSystem).toContain('@media (prefers-reduced-motion: reduce)');
    expect(designSystem).toContain('html[data-motion="off"] *');
    expect(designSystem).not.toContain('html[data-motion="on"] *');
  });

  it('keeps collapsed navigation and content width synchronized before hydration', () => {
    expect(themeOverrides).toContain('html[data-sidebar-collapsed="true"] .global-nav');
    expect(shellLayout).toContain('html[data-sidebar-collapsed="true"] body:has(.global-nav)');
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
});
