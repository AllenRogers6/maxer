// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { listResumeDocuments, MAX_RESUME_BYTES, saveResumeDocument, ResumeStorageError } from '#lib/server/resumes.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ resumes: listResumeDocuments() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const maxRequestBytes = MAX_RESUME_BYTES + 1024 * 1024;
  const contentLength = request.headers.get('content-length');
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > maxRequestBytes) {
    return json({ error: 'Resume files must be 10 MiB or smaller.' }, { status: 413 });
  }

  const reader = request.body?.getReader();
  if (!reader) return json({ error: 'Upload must be a valid multipart form.' }, { status: 400 });
  const chunks: Uint8Array[] = [];
  let requestBytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      requestBytes += chunk.value.byteLength;
      if (requestBytes > maxRequestBytes) {
        await reader.cancel();
        return json({ error: 'Resume files must be 10 MiB or smaller.' }, { status: 413 });
      }
      chunks.push(chunk.value);
    }
  } catch {
    return json({ error: 'Upload could not be read.' }, { status: 400 });
  }

  const headers = new Headers(request.headers);
  headers.delete('content-length');
  let form: FormData;
  try {
    const boundedRequest = new Request(request.url, {
      method: 'POST',
      headers,
      body: Buffer.concat(chunks)
    });
    form = await boundedRequest.formData();
  } catch {
    return json({ error: 'Upload must be a valid multipart form.' }, { status: 400 });
  }

  const entries = [...form.entries()];
  const values = form.getAll('file');
  if (entries.length !== 1 || values.length !== 1 || !(values[0] instanceof File)) {
    return json({ error: 'Choose exactly one resume file.' }, { status: 400 });
  }

  const file = values[0];
  if (file.size > MAX_RESUME_BYTES) return json({ error: 'Resume files must be 10 MiB or smaller.' }, { status: 413 });
  try {
    const resume = saveResumeDocument(file.name, file.type, Buffer.from(await file.arrayBuffer()));
    return json({ resume }, { status: 201 });
  } catch (error) {
    if (error instanceof ResumeStorageError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Resume could not be stored securely.' }, { status: 500 });
  }
};
