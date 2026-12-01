import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ url }) => {
  const parameters = new URLSearchParams(url.searchParams);
  parameters.set('mode', 'cv');
  throw redirect(303, '/resume-builder?' + parameters.toString());
};
