import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import {
  listResumeBuilderDesigns,
  resumeBuilderDesignSchema,
  ResumeBuilderDesignError,
  saveResumeBuilderDesign
} from '#lib/server/resume-builder-designs.js';

export const GET: RequestHandler = ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const studioKind = url.searchParams.get('studioKind') ?? 'resume';
  if (studioKind !== 'resume' && studioKind !== 'cv') return json({ error: 'Invalid document studio.' }, { status: 400 });
  return json({ designs: listResumeBuilderDesigns(studioKind) });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid design data.' }, { status: 400 }); }
  const parsed = resumeBuilderDesignSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Correct the design name, layout, and settings before saving.' }, { status: 400 });
  try {
    const value = parsed.data;
    const design = saveResumeBuilderDesign({
      ...(value.id && value.expectedVersion !== undefined
        ? { id: value.id, expectedVersion: value.expectedVersion }
        : {}),
      studioKind: value.studioKind,
      name: value.name,
      description: value.description,
      template: value.template,
      design: value.design
    });
    return json({ design }, { status: value.id ? 200 : 201 });
  } catch (error) {
    if (error instanceof ResumeBuilderDesignError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'The design could not be saved.' }, { status: 500 });
  }
};
