import { redirect } from '@sveltejs/kit';
import { CAREER_PLAN_TASK_IDS } from '#lib/career-workspace.js';
import { listAchievementRecords } from '#lib/server/achievement-library.js';
import { getComingUpSnapshot } from '#lib/server/coming-up.js';
import { listCareerWorkspaces } from '#lib/server/career-workspace.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const careers = listCareerWorkspaces(locals.ownerId);
  const comingUp = getComingUpSnapshot(locals.ownerId);
  const achievements = listAchievementRecords(locals.ownerId);
  const completedCareerSteps = careers.reduce((total, career) => total + career.completedTaskIds.length, 0);
  return {
    careers,
    comingUp,
    achievementCount: achievements.length,
    reviewedAchievementCount: achievements.filter((item) => item.status === 'reviewed').length,
    completedCareerSteps,
    careerTaskCount: CAREER_PLAN_TASK_IDS.length,
    updatedAt: new Date().toISOString()
  };
};
