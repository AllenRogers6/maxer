import { json } from '@sveltejs/kit';

export async function readJsonRequestBody(
  request: Request,
  maximumLength = 8192
): Promise<unknown | Response> {
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maximumLength) {
    return json({ error: 'Planner request is too large.' }, { status: 413 });
  }
  let raw: string;
  try { raw = await request.text(); }
  catch { return json({ error: 'Invalid planner request.' }, { status: 400 }); }
  if (raw.length > maximumLength) return json({ error: 'Planner request is too large.' }, { status: 413 });
  try { return JSON.parse(raw) as unknown; }
  catch { return json({ error: 'Invalid planner request.' }, { status: 400 }); }
}
