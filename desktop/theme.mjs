import { deflateSync, inflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const DEFAULT_ACCENT = '#0D9488';
const DEFAULT_BACKGROUND = '#F4F7F8';
const isHexColor = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export function normalizeDesktopTheme(value, fallback = {}) {
  const fallbackAccent = isHexColor(fallback.accent) ? fallback.accent.toUpperCase() : DEFAULT_ACCENT;
  const fallbackBackground = isHexColor(fallback.background) ? fallback.background.toUpperCase() : DEFAULT_BACKGROUND;
  return {
    accent: isHexColor(value?.accent) ? value.accent.toUpperCase() : fallbackAccent,
    background: isHexColor(value?.background) ? value.background.toUpperCase() : fallbackBackground
  };
}

function paethPredictor(left, above, upperLeft) {
  const estimate = left + above - upperLeft;
  const leftDistance = Math.abs(estimate - left);
  const aboveDistance = Math.abs(estimate - above);
  const upperLeftDistance = Math.abs(estimate - upperLeft);
  if (leftDistance <= aboveDistance && leftDistance <= upperLeftDistance) return left;
  if (aboveDistance <= upperLeftDistance) return above;
  return upperLeft;
}

function decodeRgbaPng(png) {
  if (!Buffer.isBuffer(png) || !png.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('The tray template is not a PNG image.');
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const imageData = [];
  let offset = 8;

  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > png.length) throw new Error('The tray PNG contains a truncated chunk.');

    const data = png.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      imageData.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (!width || !height || width > 256 || height > 256 || bitDepth !== 8 || colorType !== 6 || interlace !== 0 || !imageData.length) {
    throw new Error('The tray PNG must be a non-interlaced 8-bit RGBA image.');
  }

  const stride = width * 4;
  const compressed = inflateSync(Buffer.concat(imageData));
  if (compressed.length !== (stride + 1) * height) throw new Error('The tray PNG pixel data has an invalid size.');

  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const sourceRow = y * (stride + 1);
    const filter = compressed[sourceRow];
    if (filter > 4) throw new Error('The tray PNG uses an unsupported filter.');
    for (let x = 0; x < stride; x += 1) {
      const index = y * stride + x;
      const left = x >= 4 ? pixels[index - 4] : 0;
      const above = y > 0 ? pixels[index - stride] : 0;
      const upperLeft = y > 0 && x >= 4 ? pixels[index - stride - 4] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = above;
      else if (filter === 3) predictor = Math.floor((left + above) / 2);
      else if (filter === 4) predictor = paethPredictor(left, above, upperLeft);
      pixels[index] = (compressed[sourceRow + 1 + x] + predictor) & 0xff;
    }
  }
  return { width, height, pixels };
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1);
  return crc >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const name = Buffer.from(type, 'ascii');
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, name, data, checksum]);
}

export function recolorTrayPng(template, accent) {
  const { width, height, pixels } = decodeRgbaPng(template);
  const color = isHexColor(accent) ? accent : DEFAULT_ACCENT;
  const [red, green, blue] = color.slice(1).match(/.{2}/g).map((channel) => parseInt(channel, 16));

  const channel = (value) => {
    const normalized = value / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  const accentLuminance = 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
  const whiteContrast = 1.05 / (accentLuminance + 0.05);
  const darkContrast = (accentLuminance + 0.05) / 0.05;
  const markColor = whiteContrast >= darkContrast ? [255, 255, 255] : [16, 32, 36];

  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index + 3] === 0) continue;
    const isWhiteMark = pixels[index] >= 245 && pixels[index + 1] >= 245 && pixels[index + 2] >= 245;
    const color = isWhiteMark ? markColor : [red, green, blue];
    pixels[index] = color[0];
    pixels[index + 1] = color[1];
    pixels[index + 2] = color[2];
  }

  const stride = width * 4;
  const scanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (stride + 1);
    scanlines[row] = 0;
    pixels.copy(scanlines, row + 1, y * stride, (y + 1) * stride);
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const imageData = deflateSync(scanlines);
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', imageData),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}
