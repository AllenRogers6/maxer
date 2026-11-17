import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface TrueTypeTable {
  offset: number;
  length: number;
}

interface CmapGroup {
  start: number;
  end: number;
  glyph: number;
}

export interface TrueTypeFont {
  data: Buffer;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  bbox: [number, number, number, number];
  glyphForCodePoint(codePoint: number): number;
  widthForGlyph(glyphId: number): number;
}

export interface EmbeddedPdfFont {
  objectId: number;
  fontName: string;
  face: TrueTypeFont;
  cidByCharacter: Map<string, number>;
  objects: Buffer[];
}

export type PdfFontFallback = (character: string) => string | null;

function uint16(data: Buffer, offset: number): number {
  if (offset < 0 || offset + 2 > data.length) throw new Error('Invalid TrueType font table offset.');
  return data.readUInt16BE(offset);
}

function int16(data: Buffer, offset: number): number {
  if (offset < 0 || offset + 2 > data.length) throw new Error('Invalid TrueType font table offset.');
  return data.readInt16BE(offset);
}

function uint32(data: Buffer, offset: number): number {
  if (offset < 0 || offset + 4 > data.length) throw new Error('Invalid TrueType font table offset.');
  return data.readUInt32BE(offset);
}

function parseTrueType(data: Buffer): TrueTypeFont {
  if (data.length < 12 || uint32(data, 0) !== 0x00010000) {
    throw new Error('The bundled PDF font is not a supported TrueType font.');
  }
  const tableCount = uint16(data, 4);
  const tables = new Map<string, TrueTypeTable>();
  for (let index = 0; index < tableCount; index += 1) {
    const record = 12 + index * 16;
    const tag = data.toString('ascii', record, record + 4);
    const offset = uint32(data, record + 8);
    const length = uint32(data, record + 12);
    if (offset + length > data.length) throw new Error('The bundled PDF font contains an invalid table.');
    tables.set(tag, { offset, length });
  }
  const table = (tag: string, minimumLength: number): TrueTypeTable => {
    const found = tables.get(tag);
    if (!found || found.length < minimumLength) throw new Error('The bundled PDF font is missing its ' + tag + ' table.');
    return found;
  };

  const head = table('head', 54);
  const hhea = table('hhea', 36);
  const maxp = table('maxp', 6);
  const hmtx = table('hmtx', 4);
  const cmap = table('cmap', 4);
  const unitsPerEm = uint16(data, head.offset + 18);
  const glyphCount = uint16(data, maxp.offset + 4);
  const metricCount = uint16(data, hhea.offset + 34);
  if (!unitsPerEm || !glyphCount || !metricCount || metricCount > glyphCount || hmtx.length < metricCount * 4) {
    throw new Error('The bundled PDF font has invalid glyph metrics.');
  }

  const cmapCount = uint16(data, cmap.offset + 2);
  const subtables: Array<{ format: number; offset: number; length: number; platform: number; encoding: number }> = [];
  for (let index = 0; index < cmapCount; index += 1) {
    const record = cmap.offset + 4 + index * 8;
    const platform = uint16(data, record);
    const encoding = uint16(data, record + 2);
    const offset = cmap.offset + uint32(data, record + 4);
    if (offset + 2 > cmap.offset + cmap.length) continue;
    const format = uint16(data, offset);
    const length = format === 12 ? uint32(data, offset + 4) : uint16(data, offset + 2);
    if ((format === 4 || format === 12) && length >= (format === 12 ? 16 : 16) && offset + length <= cmap.offset + cmap.length) {
      subtables.push({ format, offset, length, platform, encoding });
    }
  }
  const format12 = subtables.find((item) => item.format === 12 && item.platform === 3 && item.encoding === 10)
    ?? subtables.find((item) => item.format === 12);
  const format4 = subtables.find((item) => item.format === 4 && item.platform === 3)
    ?? subtables.find((item) => item.format === 4 && item.platform === 0);
  if (!format12 && !format4) throw new Error('The bundled PDF font has no supported Unicode character map.');

  const groups: CmapGroup[] = [];
  if (format12) {
    const count = uint32(data, format12.offset + 12);
    if (count > 200000 || 16 + count * 12 > format12.length) throw new Error('The bundled PDF font has an invalid Unicode character map.');
    for (let index = 0; index < count; index += 1) {
      const offset = format12.offset + 16 + index * 12;
      groups.push({
        start: uint32(data, offset),
        end: uint32(data, offset + 4),
        glyph: uint32(data, offset + 8)
      });
    }
  }

  let format4Segments: Array<{ end: number; start: number; delta: number; rangeOffset: number; rangeWordOffset: number }> = [];
  if (format4) {
    const segmentCount = uint16(data, format4.offset + 6) / 2;
    const endCodesStart = format4.offset + 14;
    const startCodesStart = endCodesStart + segmentCount * 2 + 2;
    const deltasStart = startCodesStart + segmentCount * 2;
    const rangeOffsetsStart = deltasStart + segmentCount * 2;
    if (!segmentCount || rangeOffsetsStart + segmentCount * 2 > format4.offset + format4.length) {
      throw new Error('The bundled PDF font has an invalid BMP character map.');
    }
    format4Segments = Array.from({ length: segmentCount }, (_, index) => ({
      end: uint16(data, endCodesStart + index * 2),
      start: uint16(data, startCodesStart + index * 2),
      delta: int16(data, deltasStart + index * 2),
      rangeOffset: uint16(data, rangeOffsetsStart + index * 2),
      rangeWordOffset: rangeOffsetsStart + index * 2
    }));
  }

  const glyphForCodePoint = (codePoint: number): number => {
    if (format12 && groups.length) {
      let low = 0;
      let high = groups.length - 1;
      while (low <= high) {
        const middle = (low + high) >>> 1;
        const group = groups[middle]!;
        if (codePoint < group.start) high = middle - 1;
        else if (codePoint > group.end) low = middle + 1;
        else {
          const glyph = group.glyph + codePoint - group.start;
          return glyph > 0 && glyph < glyphCount ? glyph : 0;
        }
      }
    }
    if (format4 && codePoint <= 0xffff) {
      let low = 0;
      let high = format4Segments.length - 1;
      while (low <= high) {
        const middle = (low + high) >>> 1;
        const segment = format4Segments[middle]!;
        if (codePoint > segment.end) low = middle + 1;
        else if (codePoint < segment.start) high = middle - 1;
        else {
          if (segment.rangeOffset === 0) {
            const glyph = (codePoint + segment.delta) & 0xffff;
            return glyph < glyphCount ? glyph : 0;
          }
          const glyphOffset = segment.rangeWordOffset + segment.rangeOffset + (codePoint - segment.start) * 2;
          if (glyphOffset + 2 > format4.offset + format4.length) return 0;
          const glyph = uint16(data, glyphOffset);
          if (!glyph) return 0;
          const adjusted = (glyph + segment.delta) & 0xffff;
          return adjusted < glyphCount ? adjusted : 0;
        }
      }
    }
    return 0;
  };

  const numHMetrics = metricCount;
  const widthForGlyph = (glyphId: number): number => {
    if (!Number.isInteger(glyphId) || glyphId < 0 || glyphId >= glyphCount) return 0;
    const metricIndex = Math.min(glyphId, numHMetrics - 1);
    return uint16(data, hmtx.offset + metricIndex * 4);
  };
  const os2 = tables.get('OS/2');
  const capHeight = os2 && os2.length >= 90 && uint16(data, os2.offset) >= 2
    ? int16(data, os2.offset + 88)
    : Math.round(int16(data, hhea.offset + 4) * 0.7);

  return {
    data,
    unitsPerEm,
    ascent: int16(data, hhea.offset + 4),
    descent: int16(data, hhea.offset + 6),
    capHeight,
    bbox: [
      int16(data, head.offset + 36),
      int16(data, head.offset + 38),
      int16(data, head.offset + 40),
      int16(data, head.offset + 42)
    ],
    glyphForCodePoint,
    widthForGlyph
  };
}

const fontCache = new Map<string, TrueTypeFont>();

function loadFont(bold: boolean): TrueTypeFont {
  const key = bold ? 'bold' : 'regular';
  const cached = fontCache.get(key);
  if (cached) return cached;
  const filename = bold ? 'NotoSans-Bold.ttf.base64' : 'NotoSans-Regular.ttf.base64';
  const path = resolve(process.cwd(), 'static', 'fonts', filename);
  const encoded = readFileSync(path, 'utf8').replace(/\\s+/g, '');
  const face = parseTrueType(Buffer.from(encoded, 'base64'));
  fontCache.set(key, face);
  return face;
}

function scaleMetric(value: number, face: TrueTypeFont): number {
  return Math.round(value * 1000 / face.unitsPerEm);
}

function normalizeText(value: string, face: TrueTypeFont, fallback: PdfFontFallback): string {
  return Array.from(value, (character) => {
    if (face.glyphForCodePoint(character.codePointAt(0) ?? 0) !== 0) return character;
    const replacement = fallback(character);
    if (replacement && Array.from(replacement).every((item) => face.glyphForCodePoint(item.codePointAt(0) ?? 0) !== 0)) return replacement;
    throw new Error('This PDF font cannot represent: ' + character + '. Export as DOCX or TXT to preserve this character.');
  }).join('');
}

function utf16Hex(value: string): string {
  const encoded = Buffer.from(value, 'utf16le');
  const hex: string[] = [];
  for (let offset = 0; offset < encoded.length; offset += 2) {
    hex.push(encoded.readUInt16LE(offset).toString(16).padStart(4, '0'));
  }
  return hex.join('').toUpperCase();
}

function makeStream(dictionary: string, data: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from('<< ' + dictionary + ' /Length ' + data.length + ' >>\\nstream\\n', 'ascii'),
    data,
    Buffer.from('\\nendstream', 'ascii')
  ]);
}

function buildToUnicodeCmap(entries: Array<{ cid: number; character: string }>): Buffer {
  const chunks: string[] = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /NotoSans-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange'
  ];
  for (let offset = 0; offset < entries.length; offset += 100) {
    const group = entries.slice(offset, offset + 100);
    chunks.push(group.length + ' beginbfchar');
    for (const entry of group) {
      chunks.push('<' + entry.cid.toString(16).padStart(4, '0').toUpperCase() + '> <' + utf16Hex(entry.character) + '>');
    }
    chunks.push('endbfchar');
  }
  chunks.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end');
  return Buffer.from(chunks.join('\\n'), 'ascii');
}

export function buildEmbeddedPdfFont(
  bold: boolean,
  usedText: string,
  startObjectId: number,
  fallback: PdfFontFallback
): EmbeddedPdfFont {
  const face = loadFont(bold);
  const normalized = normalizeText(usedText, face, fallback).replace(/[\\r\\n\\t]/g, ' ');
  const characters = [...new Set(Array.from(normalized))];
  if (characters.length > 65534) throw new Error('The PDF contains too many unique characters for embedded font encoding.');
  const cidByCharacter = new Map(characters.map((character, index) => [character, index + 1]));
  const entries = characters.map((character, index) => ({ character, cid: index + 1 }));
  const cidToGlyph = Buffer.alloc((characters.length + 1) * 2);
  const widths: number[] = [];
  for (const entry of entries) {
    const glyph = face.glyphForCodePoint(entry.character.codePointAt(0) ?? 0);
    cidToGlyph.writeUInt16BE(glyph, entry.cid * 2);
    widths.push(scaleMetric(face.widthForGlyph(glyph), face));
  }
  const cidFontId = startObjectId + 1;
  const descriptorId = startObjectId + 2;
  const fontFileId = startObjectId + 3;
  const cidMapId = startObjectId + 4;
  const toUnicodeId = startObjectId + 5;
  const fontName = bold ? 'NotoSansBold' : 'NotoSansRegular';
  const bbox = face.bbox.map((value) => scaleMetric(value, face)).join(' ');
  const descriptor = '<< /Type /FontDescriptor /FontName /' + fontName +
    ' /Flags 32 /FontBBox [' + bbox + '] /ItalicAngle 0 /Ascent ' + scaleMetric(face.ascent, face) +
    ' /Descent ' + scaleMetric(face.descent, face) + ' /CapHeight ' + scaleMetric(face.capHeight, face) +
    ' /StemV ' + (bold ? 120 : 80) + ' /FontFile2 ' + fontFileId + ' 0 R >>';
  const widthsArray = '[1 [' + widths.join(' ') + ']]';
  const cidFont = '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /' + fontName +
    ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>' +
    ' /FontDescriptor ' + descriptorId + ' 0 R /DW 1000 /W ' + widthsArray +
    ' /CIDToGIDMap ' + cidMapId + ' 0 R >>';
  const type0 = '<< /Type /Font /Subtype /Type0 /BaseFont /' + fontName +
    ' /Encoding /Identity-H /DescendantFonts [' + cidFontId + ' 0 R] /ToUnicode ' + toUnicodeId + ' 0 R >>';
  const objects = [
    Buffer.from(type0, 'ascii'),
    Buffer.from(cidFont, 'ascii'),
    Buffer.from(descriptor, 'ascii'),
    makeStream('/Length1 ' + face.data.length, face.data),
    makeStream('', cidToGlyph),
    makeStream('', buildToUnicodeCmap(entries))
  ];
  return { objectId: startObjectId, fontName, face, cidByCharacter, objects };
}

export function encodeEmbeddedPdfText(value: string, font: EmbeddedPdfFont, fallback: PdfFontFallback): string {
  const normalized = normalizeText(value, font.face, fallback);
  const hex = Array.from(normalized, (character) => {
    const cid = font.cidByCharacter.get(character);
    if (!cid) throw new Error('A PDF line contains a character missing from the embedded font map.');
    return cid.toString(16).padStart(4, '0').toUpperCase();
  }).join('');
  return '<' + hex + '>';
}

export function measureEmbeddedPdfText(value: string, font: EmbeddedPdfFont, fontSize: number, fallback: PdfFontFallback): number {
  const normalized = normalizeText(value, font.face, fallback);
  const units = Array.from(normalized).reduce((sum, character) => {
    const glyph = font.face.glyphForCodePoint(character.codePointAt(0) ?? 0);
    return sum + font.face.widthForGlyph(glyph);
  }, 0);
  return units * fontSize / font.face.unitsPerEm;
}

export function normalizeEmbeddedPdfText(value: string, font: EmbeddedPdfFont, fallback: PdfFontFallback): string {
  return normalizeText(value, font.face, fallback);
}
