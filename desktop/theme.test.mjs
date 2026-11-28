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
