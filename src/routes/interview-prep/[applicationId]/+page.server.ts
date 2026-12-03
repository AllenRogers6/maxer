import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';
import { listAchievementRecords } from '#lib/server/achievement-library.js';
import {
  getInterviewPreparationStudio,
  InterviewPreparationError
} from '#lib/server/interview-preparation.js';

export const load: PageServerLoad = ({ locals, params }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  try {
    return {
      ...getInterviewPreparationStudio(params.applicationId),
      achievements: listAchievementRecords(locals.ownerId)
    };
  } catch (cause) {
    if (cause instanceof InterviewPreparationError) throw error(cause.status, cause.message);
    throw cause;
  }
};
