import { deflateRawSync } from 'node:zlib';
import type { TailoredResumeContent } from './resume-tailorings.js';
import type { CoverLetterContent } from './cover-letters.js';

export type DocumentBlock =
  | { type: 'title'; text: string }
  | { type: 'subtitle'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullet'; text: string };

const MAX_DOCUMENT_CHARACTERS = 60000;
const LETTER_WIDTH = 612;
const LETTER_HEIGHT = 792;
export type ResumeTemplate = 'ats' | 'modern' | 'compact' | 'executive';

export const RESUME_TEMPLATES: ReadonlyArray<{ id: ResumeTemplate; label: string; description: string }> = [
  { id: 'ats', label: 'ATS Classic', description: 'Plain, highly readable single-column layout.' },
  { id: 'modern', label: 'Modern Teal', description: 'Refined spacing with a restrained teal accent.' },
  { id: 'compact', label: 'Compact', description: 'Space-efficient layout for longer experience.' },
  { id: 'executive', label: 'Executive', description: 'Larger hierarchy and formal navy accent.' }
];

type TemplateStyle = {
  margin: number; titleSize: number; subtitleSize: number; headingSize: number; bodySize: number;
  titleColor: string; accentColor: string; bodyColor: string;
  titleHex: string; accentHex: string; bodyHex: string;
  headingBefore: number; paragraphAfter: number; bulletAfter: number;
};

const TEMPLATE_STYLES: Record<ResumeTemplate, TemplateStyle> = {
  ats: { margin: 52, titleSize: 22, subtitleSize: 9, headingSize: 10, bodySize: 9.2, titleColor: '0.08 0.10 0.13', accentColor: '0.16 0.25 0.37', bodyColor: '0.10 0.12 0.15', titleHex: '141A22', accentHex: '29405E', bodyHex: '191F26', headingBefore: 5, paragraphAfter: 3, bulletAfter: 2 },
  modern: { margin: 50, titleSize: 24, subtitleSize: 9, headingSize: 10.5, bodySize: 9.4, titleColor: '0.08 0.16 0.19', accentColor: '0.04 0.38 0.39', bodyColor: '0.12 0.16 0.17', titleHex: '14292F', accentHex: '0A6164', bodyHex: '1F292B', headingBefore: 8, paragraphAfter: 5, bulletAfter: 3 },
  compact: { margin: 42, titleSize: 20, subtitleSize: 8.5, headingSize: 9.5, bodySize: 8.6, titleColor: '0.09 0.14 0.22', accentColor: '0.17 0.31 0.51', bodyColor: '0.12 0.15 0.19', titleHex: '17243A', accentHex: '2B4F82', bodyHex: '1F2730', headingBefore: 5, paragraphAfter: 2, bulletAfter: 1 },
  executive: { margin: 58, titleSize: 26, subtitleSize: 9, headingSize: 11, bodySize: 9.5, titleColor: '0.10 0.16 0.25', accentColor: '0.25 0.32 0.43', bodyColor: '0.12 0.15 0.19', titleHex: '1A2940', accentHex: '40516D', bodyHex: '202832', headingBefore: 10, paragraphAfter: 6, bulletAfter: 4 }
};

function getTemplateStyle(template: ResumeTemplate = 'modern'): TemplateStyle {
  return TEMPLATE_STYLES[template] ?? TEMPLATE_STYLES.modern;
}
const CP1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85,
  0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
  0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92,
  0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c,
  0x017e: 0x9e, 0x0178: 0x9f
};

function cleanText(value: string): string {
  return value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, MAX_DOCUMENT_CHARACTERS);
}

function splitLines(value: string): string[] {
  return cleanText(value).split('\n').map((line) => line.trim()).filter(Boolean);
}

export function buildResumeDocumentBlocks(content: TailoredResumeContent): DocumentBlock[] {
  const blocks: DocumentBlock[] = [
    { type: 'title', text: content.fullName },
    { type: 'subtitle', text: [content.email, content.phone, content.location || [content.city, content.state, content.postalCode, content.country].filter(Boolean).join(', ')].filter(Boolean).join('  |  ') },
    { type: 'paragraph', text: [content.targetTitle, content.targetEmployer].filter(Boolean).join('  ·  ') }
  ];
  const addSection = (heading: string, value: string, bullets = false) => {
    const lines = splitLines(value);
    if (!lines.length) return;
    blocks.push({ type: 'heading', text: heading });
    for (const line of lines) blocks.push({ type: bullets ? 'bullet' : 'paragraph', text: line });
  };
  addSection('Professional Summary', content.summary);
  const skillLines = splitLines(content.skills);
  const groupedSkills: string[] = [];
  for (let offset = 0; offset < skillLines.length; offset += 4) groupedSkills.push(skillLines.slice(offset, offset + 4).join('  ·  '));
  addSection('Skills', groupedSkills.join('\n'));
  const experienceLines = splitLines(content.experience);
  if (experienceLines.length) {
    blocks.push({ type: 'heading', text: 'Work Experience' });
    for (const line of experienceLines) {
      const bullet = /^[•●▪◦*-]\s+(.+)$/.exec(line);
      blocks.push({ type: bullet ? 'bullet' : 'paragraph', text: bullet?.[1] ?? line });
    }
  }
  addSection('Education', content.education);
  addSection('Certifications and Licenses', content.certifications);
  addSection('Projects and Selected Work', content.projects ?? '');
  addSection('Volunteer Experience', content.volunteerExperience ?? '');
  addSection('Awards and Honors', content.awards ?? '');
  addSection('Languages', content.languages ?? '');
  const links: Array<[string, string]> = [
    ['LinkedIn', content.linkedinUrl ?? ''],
    ['Portfolio', content.portfolioUrl ?? ''],
    ['GitHub', content.githubUrl ?? '']
  ].filter((item): item is [string, string] => Boolean(item[1]));
  for (const line of splitLines(content.otherLinks ?? '')) {
    const match = /^(.*?)\s*[—|-]\s*(https:\/\/\S+)$/i.exec(line);
    if (match) links.push([match[1]!.trim() || 'Link', match[2]!]);
    else links.push(['Link', line]);
  }
  if (links.length) {
    blocks.push({ type: 'heading', text: 'Professional Links' });
    for (const [label, url] of links) blocks.push({ type: 'bullet', text: label + ': ' + url });
  }
  return blocks;
}

export function buildCoverLetterDocumentBlocks(content: CoverLetterContent): DocumentBlock[] {
  const blocks: DocumentBlock[] = [
    { type: 'title', text: content.fullName },
    { type: 'subtitle', text: [content.email, content.phone, content.location].filter(Boolean).join('  |  ') },
    { type: 'paragraph', text: content.recipient },
    { type: 'heading', text: content.subject },
    { type: 'paragraph', text: content.greeting },
    { type: 'paragraph', text: content.opening }
  ];
  for (const paragraph of cleanText(content.body).split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)) {
    blocks.push({ type: 'paragraph', text: paragraph });
  }
  blocks.push({ type: 'paragraph', text: content.closing });
  for (const line of splitLines(content.signOff)) blocks.push({ type: 'paragraph', text: line });
  return blocks;
}

const PDF_TRANSLITERATIONS: Record<string, string> = { ł: 'l', Ł: 'L', ø: 'o', Ø: 'O', ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', đ: 'd', Đ: 'D', ð: 'd', Ð: 'D', þ: 'th', Þ: 'TH' };

function isPdfCharacterRepresentable(character: string): boolean {
  const code = character.codePointAt(0) ?? 0x3f;
  if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || CP1252[code] !== undefined) return true;
  if (PDF_TRANSLITERATIONS[character]) return true;
  const normalized = character.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  return normalized.length === 1 && normalized.charCodeAt(0) <= 0x7e;
}

function toWinAnsi(value: string): string {
  return Array.from(cleanText(value), (character) => {
    const code = character.codePointAt(0) ?? 0x3f;
    if (code >= 0x20 && code <= 0x7e) return String.fromCharCode(code);
    if (code >= 0xa0 && code <= 0xff) return String.fromCharCode(code);
    if (CP1252[code] !== undefined) return String.fromCharCode(CP1252[code]!);
    if (PDF_TRANSLITERATIONS[character]) return PDF_TRANSLITERATIONS[character]!;
    const normalized = character.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    return normalized.length === 1 && normalized.charCodeAt(0) <= 0x7e ? normalized : '?';
  }).join('');
}

function pdfLiteral(value: string): string {
  return toWinAnsi(value).replace(/([\\()])/g, '\\$1').replace(/\n/g, ' ');
}

const HELVETICA_WIDTH_GROUPS: Array<[string, number]> = [
  [' ', 278], ['il', 222], ['.,:;!', 278], [String.fromCharCode(39), 191], [String.fromCharCode(96), 333],
  ['ft', 278], ['r', 333], ['s', 500], ['abdeghnopqu', 556], ['c', 500], ['k', 500], ['vxyz', 500], ['m', 833], ['w', 722],
  ['j', 222], ['M', 833], ['W', 944], ['@', 1015], ['%&', 889],
  ['ABCDEFGHKNOPQRSTUVWXYZ', 667], ['IJL', 556], ['T', 611],
  ['0123456789', 556], ['+', 584], ['-', 333], ['=', 584], ['<>', 584], ['^', 469], ['~', 584], ['()[]{}', 333],
  ['#$', 556], ['/', 278], ['?', 556], ['_', 556], ['|', 260], ['\\', 278]
];

const HELVETICA_REGULAR_OVERRIDES: Record<string, number> = {
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722,
  I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667,
  Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667,
  Y: 667, Z: 611, a: 556, b: 556, c: 500, d: 556, e: 556, f: 278,
  g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556,
  o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500,
  w: 722, x: 500, y: 500, z: 500
};

const HELVETICA_BOLD_OVERRIDES: Record<string, number> = {
  A: 722, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722,
  I: 278, J: 556, K: 722, L: 611, M: 833, N: 722, O: 778, P: 667,
  Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667,
  Y: 667, Z: 611, a: 556, b: 611, c: 556, d: 611, e: 556, f: 333,
  g: 611, h: 611, i: 278, j: 278, k: 556, l: 278, m: 889, n: 611,
  o: 611, p: 611, q: 611, r: 389, s: 556, t: 333, u: 611, v: 556,
  w: 778, x: 556, y: 556, z: 500
};

function measureHelveticaText(value: string, fontSize: number, bold: boolean): number {
  const widths: Record<string, number> = {};
  for (const [characters, width] of HELVETICA_WIDTH_GROUPS) {
    for (const character of characters) widths[character] = width;
  }
  const units = Array.from(toWinAnsi(value)).reduce((sum, character) =>
    sum + (bold ? HELVETICA_BOLD_OVERRIDES[character] ?? HELVETICA_REGULAR_OVERRIDES[character] ?? widths[character] ?? 556 : HELVETICA_REGULAR_OVERRIDES[character] ?? widths[character] ?? 556), 0);
  return units * fontSize / 1000;
}

function wrapTextByWidth(value: string, maxWidth: number, fontSize: number, bold: boolean): string[] {
  const lines: string[] = [];
  for (const sourceLine of cleanText(value).split(String.fromCharCode(10))) {
    const words = sourceLine.trim().split(/\\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let current = '';
    for (const word of words) {
      const candidate = current ? current + ' ' + word : word;
      if (measureHelveticaText(candidate, fontSize, bold) <= maxWidth) { current = candidate; continue; }
      if (current) { lines.push(current); current = ''; }
      if (measureHelveticaText(word, fontSize, bold) <= maxWidth) { current = word; continue; }
      let fragment = '';
      for (const character of Array.from(word)) {
        const expanded = fragment + character;
        if (fragment && measureHelveticaText(expanded, fontSize, bold) > maxWidth) { lines.push(fragment); fragment = character; }
        else fragment = expanded;
      }
      current = fragment;
    }
    if (current) lines.push(current);
  }
  return lines.length ? lines : [''];
}

function blockFontSize(block: DocumentBlock, style: TemplateStyle): number {
  return block.type === 'title' ? style.titleSize : block.type === 'subtitle' ? style.subtitleSize : block.type === 'heading' ? style.headingSize : style.bodySize;
}

function buildPdfPages(blocks: DocumentBlock[], style: TemplateStyle): string[] {
  const pages: string[] = [];
  let commands: string[] = [];
  let y = LETTER_HEIGHT - style.margin;
  const contentWidth = LETTER_WIDTH - style.margin * 2;
  const lineHeight = (size: number) => size * 1.42;
  const finishPage = () => {
    if (commands.length) {
      const pageLabel = 'Page ' + (pages.length + 1);
      const pageX = LETTER_WIDTH - style.margin - measureHelveticaText(pageLabel, 8, false);
      commands.push('0.42 0.46 0.50 rg');
      commands.push('BT /F1 8 Tf 1 0 0 1 ' + pageX.toFixed(2) + ' 22 Tm (' + pdfLiteral(pageLabel) + ') Tj ET');
      pages.push(commands.join('\n'));
    }
    commands = [];
    y = LETTER_HEIGHT - style.margin;
  };
  const drawLine = (text: string, size: number, bold: boolean, color: string, x: number) => {
    if (y < style.margin + lineHeight(size)) finishPage();
    if (y < style.margin + lineHeight(size)) throw new Error('PDF layout could not place a document line without clipping.');
    commands.push(color + ' rg');
    commands.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf 1 0 0 1 ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' Tm (' + pdfLiteral(text) + ') Tj ET');
    y -= lineHeight(size);
  };

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    const size = blockFontSize(block, style);
    const bold = block.type === 'title' || block.type === 'heading';
    const text = block.type === 'heading' ? block.text.toUpperCase() : block.text;
    const bullet = block.type === 'bullet';
    const lines = wrapTextByWidth(text, contentWidth - (bullet ? 18 : 0), size, bold);
    const before = block.type === 'title' ? 2 : block.type === 'heading' ? style.headingBefore : 0;
    const after = block.type === 'title' ? 2
      : block.type === 'subtitle' ? 12
      : block.type === 'heading' ? 2
      : block.type === 'bullet' ? style.bulletAfter
      : style.paragraphAfter;
    const extraRule = block.type === 'subtitle' ? 12 : 0;
    const blockHeight = before + lines.length * lineHeight(size) + after + extraRule;
    const pageCapacity = LETTER_HEIGHT - style.margin * 2;

    if (commands.length && blockHeight <= pageCapacity && y - blockHeight < style.margin) finishPage();

    if (block.type === 'heading' && blocks[index + 1]) {
      const following = blocks[index + 1]!;
      const nextSize = blockFontSize(following, style);
      const nextBold = following.type === 'title' || following.type === 'heading';
      const nextLines = wrapTextByWidth(following.text, contentWidth - (following.type === 'bullet' ? 18 : 0), nextSize, nextBold);
      const nextLineHeight = lineHeight(nextSize);
      if (commands.length && y - blockHeight - Math.min(2, nextLines.length) * nextLineHeight < style.margin) finishPage();
    }

    y -= before;
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      const line = lines[lineIndex]!;
      if (bullet) {
        const first = lineIndex === 0;
        drawLine(first ? '•  ' + line : line, size, false, style.bodyColor, style.margin + (first ? 9 : 18));
      } else {
        const color = block.type === 'title' ? style.titleColor
          : block.type === 'heading' ? style.accentColor
          : block.type === 'subtitle' ? '0.32 0.37 0.40'
          : style.bodyColor;
        drawLine(line, size, bold, color, style.margin);
      }
    }

    if (block.type === 'subtitle') {
      y -= 4;
      commands.push(style.accentColor + ' RG 0.9 w ' + style.margin + ' ' + y.toFixed(2) + ' m ' + (LETTER_WIDTH - style.margin) + ' ' + y.toFixed(2) + ' l S');
      y -= 8;
    } else {
      y -= after;
    }
  }

  if (commands.length || !pages.length) finishPage();
  return pages;
}

export function renderDocumentText(blocks: DocumentBlock[]): string {
  return blocks.map((block) => {
    const text = cleanText(block.text).trim();
    if (!text) return '';
    if (block.type === 'heading') return text.toUpperCase();
    if (block.type === 'bullet') return '•  ' + text;
    return text;
  }).filter(Boolean).join('\n\n').trim() + '\n';
}

export function renderDocumentPdf(blocks: DocumentBlock[], title: string, template: ResumeTemplate = 'modern'): Buffer {
  const totalText = blocks.reduce((sum, block) => sum + block.text.length, 0);
  if (totalText > MAX_DOCUMENT_CHARACTERS) throw new Error('Document content exceeds the export limit.');
  const unsupported = [...new Set(blocks.flatMap((block) => Array.from(block.text)).filter((character) => !isPdfCharacterRepresentable(character)))];
  if (unsupported.length) throw new Error('This PDF font cannot represent: ' + unsupported.slice(0, 8).join(' ') + '. Export as DOCX or TXT to preserve these characters.');
  const style = getTemplateStyle(template);
  const pageStreams = buildPdfPages(blocks, style);
  const objects: Buffer[] = [];
  const addObject = (value: string | Buffer) => objects.push(Buffer.isBuffer(value) ? value : Buffer.from(value, 'latin1'));
  addObject('<< /Type /Catalog /Pages 2 0 R >>');
  const pageObjectIds = pageStreams.map((_, index) => 5 + index * 2);
  addObject('<< /Type /Pages /Kids [' + pageObjectIds.map((id) => id + ' 0 R').join(' ') + '] /Count ' + pageStreams.length + ' >>');
  addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  for (let index = 0; index < pageStreams.length; index += 1) {
    const pageId = 5 + index * 2;
    const contentId = pageId + 1;
    const stream = Buffer.from(pageStreams[index]!, 'latin1');
    addObject('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + LETTER_WIDTH + ' ' + LETTER_HEIGHT + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + contentId + ' 0 R >>');
    addObject(Buffer.concat([
      Buffer.from('<< /Length ' + stream.length + ' >>\nstream\n', 'ascii'),
      stream,
      Buffer.from('\nendstream', 'ascii')
    ]));
  }
  addObject('<< /Title (' + pdfLiteral(title) + ') /Producer (Maxer) >>');
  const header = Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'binary');
  const chunks: Buffer[] = [header];
  const offsets = [0];
  let offset = header.length;
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(offset);
    const object = Buffer.concat([
      Buffer.from((index + 1) + ' 0 obj\n', 'ascii'),
      objects[index]!,
      Buffer.from('\nendobj\n', 'ascii')
    ]);
    chunks.push(object);
    offset += object.length;
  }
  const xrefOffset = offset;
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (let index = 1; index < offsets.length; index += 1) xref += String(offsets[index]!).padStart(10, '0') + ' 00000 n \n';
  const trailer = 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R /Info ' + objects.length + ' 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n';
  chunks.push(Buffer.from(xref + trailer, 'ascii'));
  return Buffer.concat(chunks);
}

function xmlEscape(value: string): string {
  return cleanText(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function docxParagraph(block: DocumentBlock): string {
  const style = block.type === 'title' ? 'Title' : block.type === 'subtitle' ? 'Subtitle' : block.type === 'heading' ? 'Heading1' : 'Normal';
  const indent = block.type === 'bullet' ? '<w:ind w:left="360" w:hanging="180"/>' : '';
  const text = cleanText(block.text).split('\n').map((line, index) =>
    (index ? '<w:r><w:br/></w:r>' : '') + '<w:r><w:t xml:space="preserve">' + xmlEscape(block.type === 'bullet' && index === 0 ? '•  ' + line : line) + '</w:t></w:r>'
  ).join('');
  return '<w:p><w:pPr><w:pStyle w:val="' + style + '"/>' + indent + '</w:pPr>' + text + '</w:p>';
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipEntries(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.content, 'utf8');
    const compressed = deflateRawSync(raw, { level: 6 });
    const crc = crc32(raw);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    localParts.push(local, compressed);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(localOffset, 42);
    name.copy(central, 46);
    centralParts.push(central);
    localOffset += local.length + compressed.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

export function renderDocumentDocx(blocks: DocumentBlock[], title: string, template: ResumeTemplate = 'modern'): Buffer {
  const totalText = blocks.reduce((sum, block) => sum + block.text.length, 0);
  if (totalText > MAX_DOCUMENT_CHARACTERS) throw new Error('Document content exceeds the export limit.');
  const style = getTemplateStyle(template);
  const documentXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>',
    blocks.map(docxParagraph).join('\n'),
    '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="' + Math.round(style.margin * 20) + '" w:right="' + Math.round(style.margin * 20) + '" w:bottom="' + Math.round(style.margin * 20) + '" w:left="' + Math.round(style.margin * 20) + '" w:header="420" w:footer="420" w:gutter="0"/></w:sectPr>',
    '</w:body></w:document>'
  ].join('\n');
  const stylesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:lang w:val="en-US"/><w:sz w:val="' + Math.round(style.bodySize * 2) + '"/><w:szCs w:val="' + Math.round(style.bodySize * 2) + '"/><w:color w:val="' + style.bodyHex + '"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="' + Math.round(style.paragraphAfter * 20) + '" w:line="280"/></w:pPr></w:pPrDefault></w:docDefaults>',
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>',
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + Math.round(style.titleSize * 2) + '"/><w:color w:val="' + style.titleHex + '"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="180"/></w:pPr><w:rPr><w:sz w:val="' + Math.round(style.subtitleSize * 2) + '"/><w:color w:val="52616B"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="' + Math.round(style.headingBefore * 20) + '" w:after="90"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + Math.round(style.headingSize * 2) + '"/><w:color w:val="' + style.accentHex + '"/></w:rPr></w:style>',
    '</w:styles>'
  ].join('\n');
  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
    '</Types>'
  ].join('\n');
  const rootRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>',
    '</Relationships>'
  ].join('\n');
  const documentRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '</Relationships>'
  ].join('\n');
  const escapedTitle = xmlEscape(title);
  const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + escapedTitle + '</dc:title><dc:creator>Maxer</dc:creator><cp:lastModifiedBy>Maxer</cp:lastModifiedBy></cp:coreProperties>';
  const app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Maxer</Application></Properties>';
  return zipEntries([
    { name: '[Content_Types].xml', content: contentTypes },
    { name: '_rels/.rels', content: rootRels },
    { name: 'word/document.xml', content: documentXml },
    { name: 'word/_rels/document.xml.rels', content: documentRels },
    { name: 'word/styles.xml', content: stylesXml },
    { name: 'docProps/core.xml', content: core },
    { name: 'docProps/app.xml', content: app }
  ]);
}
