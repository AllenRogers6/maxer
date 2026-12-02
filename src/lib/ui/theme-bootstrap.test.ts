import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEME_PRESETS } from './theme.js';

const appTemplate = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
const bootstrap = appTemplate.match(/<script\b(?=[^>]*\bid="maxer-theme-bootstrap")[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? '';

describe('first-paint theme bootstrap', () => {
  it('provides the request nonce required by the application CSP', () => {
    const scriptTag = appTemplate.match(/<script\b(?=[^>]*\bid="maxer-theme-bootstrap")[^>]*>/)?.[0] ?? '';

    expect(scriptTag).toContain('nonce="%sveltekit.nonce%"');
  });

  it('runs synchronously before generated styles and before the body', () => {
    const head = appTemplate.indexOf('%sveltekit.head%');
    const script = appTemplate.indexOf('<script id="maxer-theme-bootstrap"');
    const body = appTemplate.indexOf('<body');

    expect(head).toBeGreaterThanOrEqual(0);
    expect(head).toBeGreaterThan(script);
    expect(body).toBeGreaterThan(head);
    expect(bootstrap).toContain("localStorage.getItem('maxer-theme-v1')");
    expect(bootstrap).toContain("root.style.setProperty(name, token)");
    expect(bootstrap).toContain("'--mx-surface': selected.surface");
    expect(bootstrap).toContain("'--mx-background': selected.background");
    expect(bootstrap).not.toContain("'--panel':");
    expect(bootstrap).not.toContain("'--surface':");
    expect(bootstrap).toContain("root.dataset.theme = dark ? 'dark' : 'light'");
    expect(bootstrap).toContain("root.style.backgroundColor = selected.background");
    expect(bootstrap).toContain("root.style.color = text");
    expect(bootstrap).toContain("root.dataset.sidebarCollapsed = window.localStorage.getItem('maxer-sidebar-collapsed-v1') === 'true' ? 'true' : 'false'");
  });

  it('starts with the current neutral canvas theme color before the bootstrap runs', () => {
    expect(appTemplate).toContain('<meta name="theme-color" content="#F6F7F8" />');
  });

  it('keeps the first-paint color values and surface treatment synchronized with the design system', () => {
    expect(bootstrap).toContain("background: dark ? '#13191E' : '#F6F7F8'");
    expect(bootstrap).toContain("surface: dark ? '#1C252C' : '#FFFFFF'");
    expect(bootstrap).toContain("surfaceMuted: dark ? '#25313A' : '#F0F2F4'");
    expect(bootstrap).toContain("text: dark ? '#E7EDF2' : '#1B252E'");
    expect(bootstrap).toContain("muted: dark ? '#ABB8C3' : '#5D6974'");
    expect(bootstrap).toContain("border: dark ? '#34424D' : '#DCE2E7'");
    expect(bootstrap).toContain('const border = ensureContrastOnAll(selected.border, surfaces, 3)');
    expect(bootstrap).toContain("'--mx-border': border");
    expect(bootstrap).toContain('const ensureContrastOnAll = (foreground, backgrounds, minimum = 4.5)');
    expect(bootstrap).toContain("'--mx-gradient-surface': selected.surfaceMuted");
    expect(bootstrap).not.toContain('linear-gradient(120deg');
  });

  it('keeps every selectable palette and accent synchronized before hydration', () => {
    for (const [preset, theme] of Object.entries(THEME_PRESETS)) {
      expect(bootstrap).toContain(preset + ": '" + theme.accent + "'");
    }
  });

  it('falls back to the system appearance when local storage is unavailable or invalid', () => {
    expect(bootstrap).toContain('Storage may be disabled');
    expect(bootstrap).toContain("window.matchMedia('(prefers-color-scheme: dark)').matches");
    expect(bootstrap.indexOf('Storage may be disabled')).toBeLessThan(
      bootstrap.indexOf("window.matchMedia('(prefers-color-scheme: dark)').matches")
    );
    expect(bootstrap).toContain("saved.mode === 'light' || saved.mode === 'dark' ? saved.mode : 'system'");
  });
});
