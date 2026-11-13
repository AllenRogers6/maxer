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
const PAGE_MARGIN = 54;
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
    { type: 'subtitle', text: [content.email, content.phone, content.location].filter(Boolean).join('  |  ') },
    { type: 'paragraph', text: [content.targetTitle, content.targetEmployer].filter(Boolean).join('  ·  ') }
  ];
  const addSection = (heading: string, value: string, bullets = false) => {
    const lines = splitLines(value);
    if (!lines.length) return;
    blocks.push({ type: 'heading', text: heading });
    for (const line of lines) blocks.push({ type: bullets ? 'bullet' : 'paragraph', text: line });
  };
  addSection('Professional Summary', content.summary);
  addSection('Skills', content.skills, true);
  addSection('Work Experience', content.experience);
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

function toWinAnsi(value: string): string {
  return Array.from(cleanText(value), (character) => {
    const code = character.codePointAt(0) ?? 0x3f;
    if (code >= 0x20 && code <= 0x7e) return String.fromCharCode(code);
    if (code >= 0xa0 && code <= 0xff) return String.fromCharCode(code);
    if (CP1252[code] !== undefined) return String.fromCharCode(CP1252[code]!);
    const normalized = character.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    return normalized.length === 1 && normalized.charCodeAt(0) <= 0x7e ? normalized : '?';
  }).join('');
}

function pdfLiteral(value: string): string {
  return toWinAnsi(value).replace(/([\\()])/g, '\\$1').replace(/\n/g, ' ');
}

function wrapText(value: string, maxCharacters: number): string[] {
  const lines: string[] = [];
  for (const sourceLine of cleanText(value).split('\n')) {
    const words = sourceLine.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      if (word.length > maxCharacters) {
        if (current) {
          lines.push(current);
          current = '';
        }
        for (let offset = 0; offset < word.length; offset += maxCharacters) {
          const part = word.slice(offset, offset + maxCharacters);
          if (part.length === maxCharacters) lines.push(part);
          else current = part;
        }
        continue;
      }
      const candidate = current ? current + ' ' + word : word;
      if (candidate.length > maxCharacters && current) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length ? lines : [''];
}

function blockFontSize(block: DocumentBlock): number {
  return block.type === 'title' ? 22 : block.type === 'subtitle' ? 9 : block.type === 'heading' ? 10.5 : 9.7;
}

function blockMaxCharacters(block: DocumentBlock): number {
  const indent = block.type === 'bullet' ? 8 : 0;
  return Math.max(18, Math.floor((LETTER_WIDTH - PAGE_MARGIN * 2 - indent) / (blockFontSize(block) * 0.51)));
}

function buildPdfPage(blocks: DocumentBlock[]): string {
  const commands: string[] = [];
  let y = LETTER_HEIGHT - PAGE_MARGIN;
  const contentWidth = LETTER_WIDTH - PAGE_MARGIN * 2;
  const addText = (text: string, size: number, bold: boolean, color: string, x = PAGE_MARGIN) => {
    const maxCharacters = Math.max(18, Math.floor((contentWidth - (x - PAGE_MARGIN)) / (size * 0.51)));
    const lines = wrapText(text, maxCharacters);
    const lineHeight = size * 1.42;
    for (const line of lines) {
      if (y < PAGE_MARGIN + lineHeight) return false;
      commands.push(color + ' rg');
      commands.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf 1 0 0 1 ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' Tm (' + pdfLiteral(line) + ') Tj ET');
      y -= lineHeight;
    }
    return true;
  };
  for (const block of blocks) {
    if (block.type === 'title') {
      y -= 2;
      if (!addText(block.text, 22, true, '0.08 0.16 0.19')) break;
      y -= 2;
    } else if (block.type === 'subtitle') {
      if (!addText(block.text, 9, false, '0.28 0.34 0.36')) break;
      y -= 9;
    } else if (block.type === 'heading') {
      y -= 7;
      if (y < PAGE_MARGIN + 20) break;
      if (!addText(block.text.toUpperCase(), 10.5, true, '0.04 0.38 0.39')) break;
      y -= 2;
    } else if (block.type === 'bullet') {
      if (!addText('•  ' + block.text, 9.7, false, '0.12 0.16 0.17', PAGE_MARGIN + 8)) break;
      y -= 2;
    } else {
      if (!addText(block.text, 9.7, false, '0.12 0.16 0.17')) break;
      y -= 5;
    }
  }
  return commands.join('\n');
}

function buildPdfPages(blocks: DocumentBlock[]): string[] {
  const fragments: DocumentBlock[] = [];
  for (const block of blocks) {
    const lines = wrapText(block.text, blockMaxCharacters(block));
    for (let offset = 0; offset < lines.length; offset += 12) {
      fragments.push({ ...block, text: lines.slice(offset, offset + 12).join('\n') });
    }
  }
  const pages: DocumentBlock[][] = [];
  let current: DocumentBlock[] = [];
  let currentHeight = 0;
  for (const block of fragments) {
    const size = blockFontSize(block);
    const lineCount = wrapText(block.text, blockMaxCharacters(block)).length;
    const spacing = block.type === 'heading' ? 13 : block.type === 'title' ? 4 : block.type === 'subtitle' ? 9 : block.type === 'paragraph' ? 5 : 2;
    const estimatedHeight = lineCount * size * 1.42 + spacing;
    if (current.length && currentHeight + estimatedHeight > LETTER_HEIGHT - PAGE_MARGIN * 2) {
      pages.push(current);
      current = [];
      currentHeight = 0;
    }
    current.push(block);
    currentHeight += estimatedHeight;
  }
  if (current.length || !pages.length) pages.push(current);
  return pages.map(buildPdfPage);
}

export function renderDocumentPdf(blocks: DocumentBlock[], title: string): Buffer {
  const totalText = blocks.reduce((sum, block) => sum + block.text.length, 0);
  if (totalText > MAX_DOCUMENT_CHARACTERS) throw new Error('Document content exceeds the export limit.');
  const pageStreams = buildPdfPages(blocks);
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

export function renderDocumentDocx(blocks: DocumentBlock[], title: string): Buffer {
  const totalText = blocks.reduce((sum, block) => sum + block.text.length, 0);
  if (totalText > MAX_DOCUMENT_CHARACTERS) throw new Error('Document content exceeds the export limit.');
  const documentXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>',
    blocks.map(docxParagraph).join('\n'),
    '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="900" w:right="1080" w:bottom="900" w:left="1080" w:header="420" w:footer="420" w:gutter="0"/></w:sectPr>',
    '</w:body></w:document>'
  ].join('\n');
  const stylesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:color w:val="1F2933"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="280"/></w:pPr></w:pPrDefault></w:docDefaults>',
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>',
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="42"/><w:color w:val="123F43"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="220"/></w:pPr><w:rPr><w:sz w:val="18"/><w:color w:val="52616B"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="260" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="23"/><w:color w:val="0A686A"/></w:rPr></w:style>',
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
