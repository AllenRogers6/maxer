import { redirect } from '@sveltejs/kit';
import { getDiagnosticSummary, listDiagnosticEvents } from '#lib/server/diagnostics.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { events: listDiagnosticEvents({ limit: 200 }), summary: getDiagnosticSummary() };
};
