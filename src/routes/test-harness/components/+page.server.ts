import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = () => {
  if (process.env.MAXER_TEST_COMPONENT_HARNESS !== '1') error(404, 'Not found.');
  return {};
};
