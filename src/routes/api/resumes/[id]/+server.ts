import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { deleteResumeDocument, getResumeDocument } from '#lib/server/resumes.js';
import { recordApplicationDocumentExport } from '#lib/server/application-document-exports.js';

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const result = getResumeDocument(params.id);
    if (!result) return json({ error: 'Resume not found.' }, { status: 404 });
    recordApplicationDocumentExport({
      documentType: 'uploaded_resume', documentId: result.document.id, documentVersion: 1,
      format: result.document.contentType === 'application/pdf' ? 'pdf' : 'docx',
      fileSha256: result.document.sha256, byteLength: result.bytes.length
    });
    const fallbackName = result.document.filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    const encodedName = encodeURIComponent(result.document.filename).replace(/[!'()*]/g, (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase());
    return new Response(new Uint8Array(result.bytes), {
      headers: {
        'content-type': result.document.contentType,
        'content-length': String(result.bytes.length),
        'content-disposition': 'attachment; filename="' + fallbackName + '"; filename*=UTF-8\'\'' + encodedName,
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store'
      }
    });
  } catch {
    return json({ error: 'Stored resume is unavailable or failed integrity verification.' }, { status: 500 });
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    if (!deleteResumeDocument(params.id)) return json({ error: 'Resume not found.' }, { status: 404 });
    return json({ ok: true });
  } catch {
    return json({ error: 'Resume could not be deleted.' }, { status: 500 });
  }
};
