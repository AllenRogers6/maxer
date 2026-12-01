import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import test from 'node:test';
import { normalizeDesktopTheme, recolorTrayPng } from './theme.mjs';

const template = readFileSync(new URL('./maxer-tray.png', import.meta.url));

function readPixels(png) {
  let width = 0;
  let height = 0;
  const compressed = [];
  for (let offset = 8; offset + 12 <= png.length;) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
    }
    if (type === 'IDAT') compressed.push(data);
    offset += length + 12;
    if (type === 'IEND') break;
  }
  const raw = inflateSync(Buffer.concat(compressed));
  const stride = width * 4;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) raw.copy(pixels, y * stride, y * (stride + 1) + 1, (y + 1) * (stride + 1));
  return { width, height, pixels };
}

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

test('recolors only the original icon background while preserving the white Maxer mark', () => {
  const { width, height, pixels } = readPixels(recolorTrayPng(template, '#C34F74'));
  assert.equal(width, 32);
  assert.equal(height, 32);
  let accentPixels = 0;
  let whitePixels = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index] === 0xc3 && pixels[index + 1] === 0x4f && pixels[index + 2] === 0x74 && pixels[index + 3] > 0) accentPixels += 1;
    if (pixels[index] >= 245 && pixels[index + 1] >= 245 && pixels[index + 2] >= 245 && pixels[index + 3] > 0) whitePixels += 1;
  }
  assert.ok(accentPixels > 250);
  assert.ok(whitePixels > 20);
});

test('uses the safe default accent when the requested tray color is invalid', () => {
  const { pixels } = readPixels(recolorTrayPng(template, 'url(javascript:alert(1))'));
  assert.ok(pixels.some((_, index) => index % 4 === 0 && pixels[index] === 0x0d));
});

test('uses a dark mark when a custom accent is too light for a white mark', () => {
  const { pixels } = readPixels(recolorTrayPng(template, '#FFF4E5'));
  let darkMarkPixels = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index] === 16 && pixels[index + 1] === 32 && pixels[index + 2] === 36 && pixels[index + 3] > 0) darkMarkPixels += 1;
  }
  assert.ok(darkMarkPixels > 20);
});

import { runInNewContext } from 'node:vm';
import { readFileSync as readTextFile } from 'node:fs';

const preloadSource = readTextFile(new URL('./preload.cjs', import.meta.url), 'utf8');

test('Electron preload emits only canonical theme CSS tokens', () => {
  const tokenBlock = preloadSource.match(/tokens:\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? '';
  const tokens = [...tokenBlock.matchAll(/'(--mx-[a-z0-9-]+)'\s*:/g)].map((match) => match[1]);
  assert.ok(tokens.length >= 10, 'preload should define its complete theme token set');
  assert.ok(tokenBlock.includes("'--mx-background': selected.background"));
  assert.ok(tokenBlock.includes("'--mx-surface': selected.surface"));
  assert.ok(!tokenBlock.includes("'--panel':"));
  assert.ok(!tokenBlock.includes("'--surface':"));
});


function runPreloadWithStorage(storage, { dark = false, iconNodes = [] } = {}) {
  const styles = new Map();
  const dataset = {};
  const ipcMessages = [];
  const exposed = {};
  const root = {
    style: {
      setProperty(name, value) { styles.set(name, value); },
      set colorScheme(value) { this._colorScheme = value; },
      get colorScheme() { return this._colorScheme; }
    },
    dataset,
    querySelectorAll() { return iconNodes; }
  };
  const meta = { setAttribute() {} };
  const document = {
    documentElement: root,
    querySelector() { return meta; }
  };
  class TestMutationObserver {
    observe() {}
    disconnect() {}
  }
  const contextBridge = {
    exposeInMainWorld(name, value) { exposed[name] = value; }
  };
  const ipcRenderer = {
    send(...args) { ipcMessages.push(args); },
    invoke() { return Promise.resolve({ restartScheduled: true }); }
  };
  runInNewContext(preloadSource, {
    require: () => ({ contextBridge, ipcRenderer }),
    window: {
      localStorage: { getItem(key) { return storage[key] ?? null; } },
      matchMedia(query) { return { matches: query.includes('prefers-color-scheme') ? dark : false }; }
    },
    document,
    Element: class Element {},
    MutationObserver: TestMutationObserver,
    Number,
    Object,
    Array,
    JSON,
    Promise,
    RegExp,
    Math
  });
  return { styles, dataset, ipcMessages, exposed, root };
}

test('Electron preload applies saved theme and interface preferences before page scripts', () => {
  const result = runPreloadWithStorage({
    'maxer-theme-v1': JSON.stringify({ mode: 'dark', preset: 'violet' }),
    'maxer-interface-preferences-v1': JSON.stringify({ animations: false, mode: 'advanced' }),
    'maxer-material-icons-v1': JSON.stringify({ style: 'sharp', jobs: 'manage_search' })
  }, { dark: false });

  assert.equal(result.styles.get('--mx-accent'), '#7656C8');
  assert.equal(result.styles.get('--mx-background'), '#10191D');
  assert.equal(result.root.style.backgroundColor, '#10191D');
  assert.equal(result.root.style.color, '#EAF2F2');
  assert.equal(result.dataset.theme, 'dark');
  assert.equal(result.dataset.motion, 'off');
  assert.equal(result.dataset.uiMode, 'advanced');
  assert.equal(result.dataset.iconStyle, 'sharp');
  assert.equal(result.ipcMessages[0][0], 'maxer:theme');
  assert.equal(result.ipcMessages[0][1].accent, '#7656C8');
  assert.equal(result.ipcMessages[0][1].background, '#10191D');
});

test('Electron preload restores custom colors before page scripts', () => {
  const result = runPreloadWithStorage({
    'maxer-theme-v1': JSON.stringify({
      mode: 'light',
      preset: 'custom',
      custom: {
        accent: '#C34F74',
        background: '#F8E8ED',
        surface: '#FFFFFF',
        surfaceMuted: '#F3DDE5',
        text: '#30131F',
        muted: '#674654',
        border: '#D8B8C5'
      }
    })
  });

  assert.equal(result.styles.get('--mx-accent'), '#C34F74');
  assert.equal(result.styles.get('--mx-background'), '#F8E8ED');
  assert.equal(result.root.style.backgroundColor, '#F8E8ED');
  assert.equal(result.root.style.color, '#30131F');
  assert.equal(result.dataset.theme, 'light');
});

test('Electron preload restores custom navigation symbols before hydration', () => {
  const icon = {
    textContent: 'work',
    getAttribute(name) { return name === 'data-icon-key' ? 'jobs' : null; },
    querySelectorAll() { return []; }
  };
  const result = runPreloadWithStorage({
    'maxer-material-icons-v1': JSON.stringify({ style: 'outlined', jobs: 'manage_search' })
  }, { iconNodes: [icon] });

  assert.equal(result.dataset.iconStyle, 'outlined');
  assert.equal(icon.textContent, 'manage_search');
});
