import assert from 'node:assert/strict';
import test from 'node:test';
import { createTrayIconDataUrl, normalizeDesktopTheme } from './theme.mjs';

test('normalizes accent and window colors from valid theme values', () => {
  assert.deepEqual(normalizeDesktopTheme({ accent: '#2563eb', background: '#10191d' }), {
    accent: '#2563EB',
    background: '#10191D'
  });
});

test('rejects malformed colors and retains the current desktop theme', () => {
  assert.deepEqual(
    normalizeDesktopTheme({ accent: 'red; background: url(evil)', background: null }, {
      accent: '#7656C8',
      background: '#202F34'
    }),
    { accent: '#7656C8', background: '#202F34' }
  );
});

test('builds a tray image with the selected theme accent and existing Maxer mark', () => {
  const dataUrl = createTrayIconDataUrl('#C34F74');
  const svg = decodeURIComponent(dataUrl.slice(dataUrl.indexOf(',') + 1));
  assert.match(dataUrl, /^data:image\/svg\+xml;charset=utf-8,/);
  assert.match(svg, /fill="#C34F74"/);
  assert.match(svg, /fill="#FFFFFF"/);
  assert.match(svg, /<path d="M5 23/);
});

test('uses a safe default when the tray accent is invalid', () => {
  const svg = decodeURIComponent(createTrayIconDataUrl('url(javascript:alert(1))').split(',')[1]);
  assert.match(svg, /fill="#0D9488"/);
  assert.doesNotMatch(svg, /javascript:/);
});
