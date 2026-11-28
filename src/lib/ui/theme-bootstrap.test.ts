import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEME_PRESETS } from './theme.js';

const appTemplate = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
const bootstrap = appTemplate.match(/<script id="maxer-theme-bootstrap">([\s\S]*?)<\/script>/)?.[1] ?? '';

describe('first-paint theme bootstrap', () => {
  it('runs synchronously after generated styles and before the body', () => {
    const head = appTemplate.indexOf('%sveltekit.head%');
    const script = appTemplate.indexOf('<script id="maxer-theme-bootstrap">');
    const body = appTemplate.indexOf('<body');

    expect(head).toBeGreaterThanOrEqual(0);
    expect(script).toBeGreaterThan(head);
    expect(body).toBeGreaterThan(script);
    expect(bootstrap).toContain("localStorage.getItem('maxer-theme-v1')");
    expect(bootstrap).toContain("root.style.setProperty(name, value)");
    expect(bootstrap).toContain("root.dataset.theme = dark ? 'dark' : 'light'");
  });

  it('keeps every selectable theme preset available before hydration', () => {
    for (const preset of Object.keys(THEME_PRESETS)) {
      expect(bootstrap).toContain(preset + ':');
    }
  });
});
