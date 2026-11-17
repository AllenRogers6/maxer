import {
  buildCoverLetterDocumentBlocks,
  buildResumeDocumentBlocks,
  renderDocumentDocx,
  renderDocumentPdf,
  type ResumeTemplate
} from './document-rendering.js';

export type ExportFormat = 'txt' | 'pdf' | 'docx';

function safeFilename(value: string): string {
  return value.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 56) || 'document';
}

export function createDocumentDownload(
  format: string,
  filenameBase: string,
  title: string,
  textContent: string,
  blocks: Parameters<typeof renderDocumentPdf>[0],
  template: ResumeTemplate = 'modern'
): Response {
  let content: Buffer | string;
  let extension: ExportFormat;
  let contentType: string;
  if (format === 'pdf') {
    content = renderDocumentPdf(blocks, title, template);
    extension = 'pdf';
    contentType = 'application/pdf';
  } else if (format === 'docx') {
    content = renderDocumentDocx(blocks, title, template);
    extension = 'docx';
    contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  } else if (format === 'txt') {
    content = textContent;
    extension = 'txt';
    contentType = 'text/plain; charset=utf-8';
  } else {
    return new Response('Unsupported export format. Choose txt, pdf, or docx.', { status: 400 });
  }
  const responseBody = Buffer.isBuffer(content) ? new Uint8Array(content) : content;
  return new Response(responseBody, {
    headers: {
      'content-type': contentType,
      'content-disposition': 'attachment; filename="' + safeFilename(filenameBase) + '.' + extension + '"',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff'
    }
  });
}

export function resumeExportBlocks(content: Parameters<typeof buildResumeDocumentBlocks>[0]) {
  return buildResumeDocumentBlocks(content);
}

export function coverLetterExportBlocks(content: Parameters<typeof buildCoverLetterDocumentBlocks>[0]) {
  return buildCoverLetterDocumentBlocks(content);
}
