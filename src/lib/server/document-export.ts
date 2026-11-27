import {
  buildCoverLetterDocumentBlocks,
  buildResumeDocumentBlocks,
  renderDocumentDocx,
  renderDocumentPdf,
  renderDocumentText,
  type ResumeTemplate,
  type PdfCjkLocale,
  type ResumeDesignOptions,
  type ResumeSectionConfig
} from './document-rendering.js';

export type ExportFormat = 'txt' | 'pdf' | 'docx';

function safeFilename(value: string): string {
  return value.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[łŁ]/g, (character) => character === 'Ł' ? 'L' : 'l')
    .replace(/[øØ]/g, (character) => character === 'Ø' ? 'O' : 'o')
    .replace(/[æÆ]/g, (character) => character === 'Æ' ? 'AE' : 'ae')
    .replace(/[œŒ]/g, (character) => character === 'Œ' ? 'OE' : 'oe')
    .replace(/ß/g, 'ss')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '').slice(0, 56) || 'document';
}

function safeUnicodeFilename(value: string): string {
  // oxlint-disable-next-line eslint/no-control-regex -- intentional control-character sanitization
  return value.normalize('NFC').replace(/[\u0000-\u001f\u007f"/]/g, '-')
    .replace(/\s+/g, ' ').trim().slice(0, 120) || 'document';
}

function encodeFilenameStar(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
    '%' + character.charCodeAt(0).toString(16).toUpperCase()
  );
}


export function createDocumentDownload(
  format: string,
  filenameBase: string,
  title: string,
  _textContent: string,
  blocks: Parameters<typeof renderDocumentPdf>[0],
  template: ResumeTemplate = 'modern',
  cjkLocale?: PdfCjkLocale,
  design?: ResumeDesignOptions
): Response {
  let content: Buffer | string;
  let extension: ExportFormat;
  let contentType: string;
  if (format === 'pdf') {
    content = renderDocumentPdf(blocks, title, template, cjkLocale, design);
    extension = 'pdf';
    contentType = 'application/pdf';
  } else if (format === 'docx') {
    content = renderDocumentDocx(blocks, title, template, design);
    extension = 'docx';
    contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  } else if (format === 'txt') {
    content = renderDocumentText(blocks);
    extension = 'txt';
    contentType = 'text/plain; charset=utf-8';
  } else {
    return new Response('Unsupported export format. Choose txt, pdf, or docx.', { status: 400 });
  }
  const responseBody = Buffer.isBuffer(content) ? new Uint8Array(content) : content;
  const unicodeFilename = safeUnicodeFilename(filenameBase) + '.' + extension;
  const asciiFilename = safeFilename(filenameBase) + '.' + extension;
  const contentLength = Buffer.isBuffer(content) ? content.length : Buffer.byteLength(content, 'utf8');
  return new Response(responseBody, {
    headers: {
      'content-type': contentType,
      'content-length': String(contentLength),
      'content-disposition': 'attachment; filename="' + asciiFilename + '"; filename*=UTF-8\'\'' + encodeFilenameStar(unicodeFilename),
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff'
    }
  });
}

export function resumeExportBlocks(
  content: Parameters<typeof buildResumeDocumentBlocks>[0],
  sections?: ResumeSectionConfig[],
  design?: ResumeDesignOptions
) {
  return buildResumeDocumentBlocks(content, sections, design);
}

export function coverLetterExportBlocks(content: Parameters<typeof buildCoverLetterDocumentBlocks>[0]) {
  return buildCoverLetterDocumentBlocks(content);
}
