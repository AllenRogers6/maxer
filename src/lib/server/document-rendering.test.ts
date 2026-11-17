import { describe, expect, it } from 'vitest';
import { inflateRawSync } from 'node:zlib';
import { createDocumentDownload } from './document-export.js';
import { renderDocumentDocx, renderDocumentPdf, renderDocumentText, type DocumentBlock } from './document-rendering.js';

function readDocxEntry(archive: Buffer, wanted: string): string {
  let offset = 0;
  while (offset + 30 < archive.length && archive.readUInt32LE(offset) === 0x04034b50) {
    const method = archive.readUInt16LE(offset + 8);
    const compressedSize = archive.readUInt32LE(offset + 18);
    const nameLength = archive.readUInt16LE(offset + 26);
    const extraLength = archive.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = archive.subarray(nameStart, nameStart + nameLength).toString('utf8');
    const dataStart = nameStart + nameLength + extraLength;
    const compressed = archive.subarray(dataStart, dataStart + compressedSize);
    if (name === wanted) {
      if (method === 0) return compressed.toString('utf8');
      if (method === 8) return inflateRawSync(compressed).toString('utf8');
    }
    offset = dataStart + compressedSize;
  }
  throw new Error('DOCX entry not found: ' + wanted);
}

describe('shared document rendering and export', () => {
  it('renders TXT from document blocks and omits empty sections', async () => {
    const blocks: DocumentBlock[] = [
      { type: 'title', text: 'Jordan Taylor' },
      { type: 'heading', text: 'Professional Summary' },
      { type: 'paragraph', text: 'Customer service professional.' },
      { type: 'heading', text: '' },
      { type: 'paragraph', text: '' },
      { type: 'bullet', text: 'Scheduling' }
    ];
    expect(renderDocumentText(blocks)).toBe(
      'Jordan Taylor\n\nPROFESSIONAL SUMMARY\n\nCustomer service professional.\n\n•  Scheduling\n'
    );
    const response = createDocumentDownload('txt', 'Müller-Łukasz-Resume', 'Resume', 'stale independent text', blocks);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('Customer service professional.');
    expect(text).not.toContain('stale independent text');
    expect(response.headers.get('content-length')).toBe(String(Buffer.byteLength(text, 'utf8')));
    expect(response.headers.get('content-disposition')).toContain('filename="Muller-Lukasz-Resume.txt"');
    expect(response.headers.get('content-disposition')).toContain("filename*=UTF-8''M%C3%BCller-%C5%81ukasz-Resume.txt");
  });

  it('preserves every block across PDF pagination with valid command separators', () => {
    const blocks: DocumentBlock[] = Array.from({ length: 70 }, (_, index) => ({
      type: 'paragraph' as const,
      text: 'ENTRY-' + index + ' ' + 'Relevant work and customer support experience '.repeat(12)
    }));
    blocks.push({ type: 'paragraph', text: 'TAIL-SENTINEL-LAST-BLOCK' });
    const pdf = renderDocumentPdf(blocks, 'Pagination test');
    const source = pdf.toString('latin1');
    expect(source).toContain('%PDF-1.4');
    expect(source).toContain(' rg\nBT ');
    expect(source).toContain('TAIL-SENTINEL-LAST-BLOCK');
    expect(source).toMatch(/\\(Page 1\\) Tj ET/);
    expect(source).toMatch(/\\(Page [2-9]\\) Tj ET/);
    expect((source.match(/\/Type \/Page \/Parent/g) ?? []).length).toBeGreaterThan(1);
  });

  it('transliterates common European names and rejects unsupported PDF glyphs instead of replacing them', () => {
    const pdf = renderDocumentPdf([{ type: 'title', text: 'Müller Łukasz' }], 'Unicode test').toString('latin1');
    expect(pdf).toContain('Müller Lukasz');
    expect(() => renderDocumentPdf([{ type: 'title', text: '李' }], 'Unsupported glyph')).toThrow(/cannot represent/);
  });

  it('keeps Unicode in DOCX XML and configures a common font and language', () => {
    const docx = renderDocumentDocx([{ type: 'title', text: 'Müller 李' }], 'Unicode document');
    const documentXml = readDocxEntry(docx, 'word/document.xml');
    const stylesXml = readDocxEntry(docx, 'word/styles.xml');
    expect(documentXml).toContain('Müller 李');
    expect(stylesXml).toContain('w:ascii="Arial"');
    expect(stylesXml).toContain('w:lang w:val="en-US"');
  });
});
