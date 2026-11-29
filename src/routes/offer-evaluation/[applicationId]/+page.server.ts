import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';
import {
  getOfferEvaluationStudio,
  OfferEvaluationError
} from '#lib/server/offer-evaluation.js';

export const load: PageServerLoad = ({ locals, params }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  try {
    return getOfferEvaluationStudio(params.applicationId);
  } catch (cause) {
    if (cause instanceof OfferEvaluationError) throw error(cause.status, cause.message);
    throw cause;
  }
};
