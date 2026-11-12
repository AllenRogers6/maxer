import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { listResumeDocuments, MAX_RESUME_BYTES, saveResumeDocument, ResumeStorageError } from '#lib/server/resumes.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ resumes: listResumeDocuments() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const contentLength = request.headers.get('content-length');
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > MAX_RESUME_BYTES + 64 * 1024) {
    return json({ error: 'Resume files must be 10 MiB or smaller.' }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: 'Upload must be a valid multipart form.' }, { status: 400 });
  }

  const entries = [...form.entries()];
  const values = form.getAll('file');
  const candidate = values[0];
  if (entries.length !== 1 || values.length !== 1 || !candidate || typeof candidate !== 'object'
    || typeof (candidate as File).arrayBuffer !== 'function'
    || typeof (candidate as File).name !== 'string'
    || typeof (candidate as File).type !== 'string'
    || !Number.isSafeInteger((candidate as File).size)) {
    return json({ error: 'Choose exactly one resume file.' }, { status: 400 });
  }

  const file = candidate as File;
  if (file.size > MAX_RESUME_BYTES) return json({ error: 'Resume files must be 10 MiB or smaller.' }, { status: 413 });
  try {
    const resume = saveResumeDocument(file.name, file.type, Buffer.from(await file.arrayBuffer()));
    return json({ resume }, { status: 201 });
  } catch (error) {
    if (error instanceof ResumeStorageError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Resume could not be stored securely.' }, { status: 500 });
  }
};
