import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { createUserNotification } from './notifications.js';

export type ProgressPeriod = 'weekly' | 'monthly' | 'yearly';
export type ProgressMetric = 'applications' | 'saved_jobs' | 'documents_created';
export type ProgressActivityType =
  | 'job_saved'
  | 'application_created'
  | 'application_applied'
  | 'interview'
  | 'offer'
  | 'resume_tailored'
  | 'cover_letter_created'
  | 'career_assessment_completed'
  | 'career_saved'
  | 'career_plan_step_completed';

export interface ProgressGoal {
  period: ProgressPeriod;
  metric: ProgressMetric;
  label: string;
  target: number;
  progress: number;
  percent: number;
  periodStart: string;
  periodEnd: string;
}

export interface ProgressReminderSettings {
  enabled: boolean;
  frequency: 'daily' | 'weekly' | 'monthly';
  time: string;
  timezone: string;
}

export interface ProgressGoalInput {
  period: ProgressPeriod;
  metric: ProgressMetric;
  target: number;
}

export interface ProgressConfigurationInput {
  goals: ProgressGoalInput[];
  reminders: ProgressReminderSettings;
}

export type ProgressQuestPeriod = 'daily' | 'weekly';
export type ProgressQuestMetric = 'saved_jobs' | 'applications' | 'documents_created' | 'career_plan_steps' | 'careers_saved';
export type ProgressQuestCategory = 'discovery' | 'preparation' | 'applications' | 'career-path';
export type ProgressAchievementCategory = 'discovery' | 'preparation' | 'applications' | 'outcomes' | 'consistency' | 'quests' | 'career-path';
export type ProgressAchievementRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export interface ProgressQuest {
  id: string;
  title: string;
  description: string;
  period: ProgressQuestPeriod;
  metric: ProgressQuestMetric;
  category: ProgressQuestCategory;
  eventTypes: ProgressActivityType[];
  progress: number;
  target: number;
  percent: number;
  rewardXp: number;
  completedAt: string | null;
  periodEndsAt: string;
}

export interface ProgressRank {
  xp: number;
  title: string;
}

export interface ProgressJourneyStats {
  discovery: number;
  preparation: number;
  applications: number;
  outcomes: number;
}

export interface ProgressJourneyMastery {
  domain: keyof ProgressJourneyStats;
  title: string;
  actions: number;
  nextTitle: string | null;
  nextThreshold: number | null;
  percent: number;
}

export interface ProgressCampaignStep {
  id: string;
  label: string;
  progress: number;
  target: number;
  percent: number;
  completed: boolean;
}

export interface ProgressCampaignChapter {
  id: string;
  title: string;
  description: string;
  steps: ProgressCampaignStep[];
  progress: number;
  totalSteps: number;
  percent: number;
  rewardXp: number;
  locked: boolean;
  completedAt: string | null;
}

export interface ProgressCareerCampaign {
  title: string;
  description: string;
  chapters: ProgressCampaignChapter[];
  completedChapters: number;
  currentChapterId: string | null;
}

export interface ProgressCosmeticTitle {
  id: string;
  label: string;
  description: string;
  unlocked: boolean;
}

export interface ProgressCosmeticFrame {
  id: string;
  label: string;
  description: string;
  unlockXp: number;
  unlocked: boolean;
}

export interface ProgressCosmetics {
  equippedTitleId: string | null;
  equippedTitle: string | null;
  equippedFrameId: string;
  titles: ProgressCosmeticTitle[];
  frames: ProgressCosmeticFrame[];
}

export interface ProgressCosmeticInput {
  titleId: string | null;
  frameId: string;
}

export interface ProgressSnapshot {
  totalXp: number;
  careerCampaign: ProgressCareerCampaign;
  cosmetics: ProgressCosmetics;
  level: number;
  rankTitle: string;
  nextRank: ProgressRank | null;
  xpIntoLevel: number;
  xpForNextLevel: number;
  streakDays: number;
  bestStreakDays: number;
  activeDays30: number;
  lifetimeActions: number;
  questsCompleted: number;
  xpThisWeek: number;
  journeyStats: ProgressJourneyStats;
  journeyMastery: ProgressJourneyMastery[];
  dailyQuests: ProgressQuest[];
  weeklyQuests: ProgressQuest[];
  activityCalendar: Array<{ date: string; count: number }>;
  goals: ProgressGoal[];
  achievements: ProgressAchievement[];
  unlockedAchievements: number;
  recentEvents: Array<{ id: string; label: string; points: number; createdAt: string }>;
  reminders: ProgressReminderSettings;
}

export interface ProgressAchievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  category: ProgressAchievementCategory;
  rarity: ProgressAchievementRarity;
  rewardXp: number;
  unlockedAt: string | null;
}

const DAY_MS = 86400000;
const LEVEL_XP = 250;
const EVENT_POINTS: Record<ProgressActivityType | 'achievement_bonus' | 'goal_bonus' | 'quest_bonus' | 'chapter_bonus', number> = {
  job_saved: 8,
  application_created: 10,
  application_applied: 50,
  interview: 80,
  offer: 200,
  resume_tailored: 15,
  cover_letter_created: 10,
  career_assessment_completed: 25,
  career_saved: 15,
  career_plan_step_completed: 15,
  achievement_bonus: 25,
  goal_bonus: 25,
  quest_bonus: 0,
  chapter_bonus: 0
};

const GOAL_DEFAULTS: ProgressGoalInput[] = [
  { period: 'weekly', metric: 'applications', target: 3 },
  { period: 'weekly', metric: 'saved_jobs', target: 5 },
  { period: 'weekly', metric: 'documents_created', target: 1 },
  { period: 'monthly', metric: 'applications', target: 12 },
  { period: 'monthly', metric: 'saved_jobs', target: 20 },
  { period: 'monthly', metric: 'documents_created', target: 4 },
  { period: 'yearly', metric: 'applications', target: 120 },
  { period: 'yearly', metric: 'saved_jobs', target: 240 },
  { period: 'yearly', metric: 'documents_created', target: 48 }
];

const GOAL_LABELS: Record<ProgressMetric, string> = {
  applications: 'Applications submitted',
  saved_jobs: 'Jobs saved',
  documents_created: 'Tailored documents'
};

const EVENT_LABELS: Record<string, string> = {
  job_saved: 'Saved a job',
  application_created: 'Started an application',
  application_applied: 'Submitted an application',
  interview: 'Reached an interview stage',
  offer: 'Received an offer',
  resume_tailored: 'Tailored a resume',
  cover_letter_created: 'Created a cover letter',
  career_assessment_completed: 'Completed a career assessment',
  career_saved: 'Saved a career path',
  career_plan_step_completed: 'Completed a career plan step',
  achievement_bonus: 'Achievement unlocked',
  goal_bonus: 'Goal completed',
  quest_bonus: 'Quest completed',
  chapter_bonus: 'Career chapter completed'
};

const ACHIEVEMENT_RULES: Array<{
  id: string;
  title: string;
  description: string;
  icon: string;
  reached: (counts: Record<string, number>, streak: number, activeDays30: number) => boolean;
}> = [
  { id: 'first_save', title: 'First Find', description: 'Save your first job.', icon: '★', reached: c => (c.job_saved ?? 0) >= 1 },
  { id: 'saved_10', title: 'Collector', description: 'Save 10 jobs worth a closer look.', icon: '▣', reached: c => (c.job_saved ?? 0) >= 10 },
  { id: 'saved_50', title: 'Opportunity Hoarder', description: 'Save 50 jobs to your shortlist.', icon: '◆', reached: c => (c.job_saved ?? 0) >= 50 },
  { id: 'first_application', title: 'Getting Serious', description: 'Create your first application record.', icon: '↗', reached: c => (c.application_created ?? 0) >= 1 },
  { id: 'first_submission', title: 'Out the Door', description: 'Submit your first application.', icon: '➤', reached: c => (c.application_applied ?? 0) >= 1 },
  { id: 'submitted_10', title: 'Consistent Climber', description: 'Submit 10 applications.', icon: '↑', reached: c => (c.application_applied ?? 0) >= 10 },
  { id: 'submitted_25', title: 'Application Pro', description: 'Submit 25 applications.', icon: '✦', reached: c => (c.application_applied ?? 0) >= 25 },
  { id: 'submitted_50', title: 'Relentless', description: 'Submit 50 applications.', icon: '⚑', reached: c => (c.application_applied ?? 0) >= 50 },
  { id: 'submitted_100', title: 'Century Club', description: 'Submit 100 applications.', icon: '100', reached: c => (c.application_applied ?? 0) >= 100 },
  { id: 'first_interview', title: 'On the Radar', description: 'Reach your first interview stage.', icon: '◎', reached: c => (c.interview ?? 0) >= 1 },
  { id: 'interviews_5', title: 'Conversation Starter', description: 'Reach five interview stages.', icon: '◉', reached: c => (c.interview ?? 0) >= 5 },
  { id: 'first_offer', title: 'The Offer', description: 'Record your first offer.', icon: '◇', reached: c => (c.offer ?? 0) >= 1 },
  { id: 'documents_5', title: 'Custom Fit', description: 'Create five tailored resumes or cover letters.', icon: '▤', reached: c => (c.resume_tailored ?? 0) + (c.cover_letter_created ?? 0) >= 5 },
  { id: 'streak_3', title: 'Three-Day Streak', description: 'Take a meaningful job-search action three days in a row.', icon: '☼', reached: (_c, streak) => streak >= 3 },
  { id: 'streak_7', title: 'One-Week Streak', description: 'Keep your momentum for seven consecutive days.', icon: '✧', reached: (_c, streak) => streak >= 7 },
  { id: 'streak_30', title: 'Unstoppable', description: 'Build a 30-day activity streak.', icon: '♛', reached: (_c, streak) => streak >= 30 },
  { id: 'streak_60', title: 'Force of Habit', description: 'Keep a 60-day activity streak.', icon: '✺', reached: (_c, streak) => streak >= 60 },
  { id: 'saved_5', title: 'Opportunity Curator', description: 'Save five jobs to review carefully.', icon: '▧', reached: c => (c.job_saved ?? 0) >= 5 },
  { id: 'saved_100', title: 'Talent Scout', description: 'Save 100 opportunities.', icon: '⌕', reached: c => (c.job_saved ?? 0) >= 100 },
  { id: 'submitted_5', title: 'Application Rhythm', description: 'Submit five applications.', icon: '➶', reached: c => (c.application_applied ?? 0) >= 5 },
  { id: 'submitted_250', title: 'Quarter Century Plus', description: 'Submit 250 applications.', icon: '✪', reached: c => (c.application_applied ?? 0) >= 250 },
  { id: 'interviews_10', title: 'Interview Regular', description: 'Reach ten interview stages.', icon: '◌', reached: c => (c.interview ?? 0) >= 10 },
  { id: 'offers_3', title: 'Offer Momentum', description: 'Record three job offers.', icon: '♢', reached: c => (c.offer ?? 0) >= 3 },
  { id: 'documents_1', title: 'First Draft', description: 'Create your first tailored resume or cover letter.', icon: '▤', reached: c => (c.resume_tailored ?? 0) + (c.cover_letter_created ?? 0) >= 1 },
  { id: 'documents_10', title: 'Document Workshop', description: 'Create ten tailored job-search documents.', icon: '▥', reached: c => (c.resume_tailored ?? 0) + (c.cover_letter_created ?? 0) >= 10 },
  { id: 'career_assessment', title: 'Know Your Direction', description: 'Complete a career discovery assessment.', icon: '⌖', reached: c => (c.career_assessment_completed ?? 0) >= 1 },
  { id: 'careers_saved_3', title: 'Path Collector', description: 'Save three careers to your private workspace.', icon: '⌘', reached: c => (c.career_saved ?? 0) >= 3 },
  { id: 'careers_saved_10', title: 'Career Cartographer', description: 'Save ten different career paths.', icon: '⌗', reached: c => (c.career_saved ?? 0) >= 10 },
  { id: 'plan_steps_3', title: 'First Steps', description: 'Complete three career action-plan steps.', icon: '☷', reached: c => (c.career_plan_step_completed ?? 0) >= 3 },
  { id: 'plan_steps_10', title: 'Plan in Motion', description: 'Complete ten career action-plan steps.', icon: '☑', reached: c => (c.career_plan_step_completed ?? 0) >= 10 },
  { id: 'plan_steps_25', title: 'Builder', description: 'Complete 25 career action-plan steps.', icon: '⌑', reached: c => (c.career_plan_step_completed ?? 0) >= 25 },
  { id: 'quest_1', title: 'Quest Accepted', description: 'Complete your first daily or weekly quest.', icon: '⚑', reached: c => (c.quest_bonus ?? 0) >= 1 },
  { id: 'quest_10', title: 'Quest Runner', description: 'Complete ten quests.', icon: '⚐', reached: c => (c.quest_bonus ?? 0) >= 10 },
  { id: 'quest_25', title: 'Quest Veteran', description: 'Complete 25 quests.', icon: '⚜', reached: c => (c.quest_bonus ?? 0) >= 25 },
  { id: 'quest_50', title: 'Quest Legend', description: 'Complete 50 quests.', icon: '✥', reached: c => (c.quest_bonus ?? 0) >= 50 },
  { id: 'active_days_10', title: 'Steady Presence', description: 'Be active on ten different days in the last 30 days.', icon: '▦', reached: (_c, _streak, activeDays) => activeDays >= 10 },
  { id: 'well_rounded', title: 'Well Rounded', description: 'Make progress across discovery, preparation, and applications.', icon: '◈', reached: c => Number((c.job_saved ?? 0) + (c.career_saved ?? 0) > 0) + Number((c.resume_tailored ?? 0) + (c.cover_letter_created ?? 0) + (c.career_plan_step_completed ?? 0) > 0) + Number((c.application_created ?? 0) + (c.application_applied ?? 0) > 0) >= 3 }
];

const RANK_TIERS: ProgressRank[] = [
  { xp: 0, title: 'Career Starter' },
  { xp: 75, title: 'Job Scout' },
  { xp: 250, title: 'Momentum Builder' },
  { xp: 750, title: 'Application Ace' },
  { xp: 1500, title: 'Interview Contender' },
  { xp: 3000, title: 'Offer Magnet' },
  { xp: 5000, title: 'Career Champion' },
  { xp: 7500, title: 'Career Strategist' },
  { xp: 10000, title: 'Career Legend' },
  { xp: 15000, title: 'Market Master' },
  { xp: 25000, title: 'Career Vanguard' }
];

interface CareerCampaignStepDefinition {
  id: string;
  label: string;
  eventTypes: ProgressActivityType[];
  target: number;
}

interface CareerCampaignChapterDefinition {
  id: string;
  title: string;
  description: string;
  rewardXp: number;
  steps: CareerCampaignStepDefinition[];
}

const CAREER_CAMPAIGN: CareerCampaignChapterDefinition[] = [
  {
    id: 'scout',
    title: 'Scout the field',
    description: 'Build a shortlist and start your first application.',
    rewardXp: 100,
    steps: [
      { id: 'save_opportunities', label: 'Save three worthwhile jobs', eventTypes: ['job_saved'], target: 3 },
      { id: 'start_application', label: 'Create an application', eventTypes: ['application_created'], target: 1 }
    ]
  },
  {
    id: 'prepare',
    title: 'Prepare your story',
    description: 'Create job-specific materials before applying.',
    rewardXp: 150,
    steps: [
      { id: 'prepare_document', label: 'Create a tailored resume or cover letter', eventTypes: ['resume_tailored', 'cover_letter_created'], target: 1 }
    ]
  },
  {
    id: 'apply',
    title: 'Put yourself forward',
    description: 'Submit applications you have reviewed and approved.',
    rewardXp: 200,
    steps: [
      { id: 'submit_applications', label: 'Submit three applications', eventTypes: ['application_applied'], target: 3 }
    ]
  },
  {
    id: 'connect',
    title: 'Start conversations',
    description: 'Move an application into an interview stage.',
    rewardXp: 300,
    steps: [
      { id: 'reach_interview', label: 'Reach an interview stage', eventTypes: ['interview'], target: 1 }
    ]
  },
  {
    id: 'outcome',
    title: 'Reach an outcome',
    description: 'Record a real offer when one arrives. This chapter is optional and does not expire.',
    rewardXp: 500,
    steps: [
      { id: 'receive_offer', label: 'Record an offer', eventTypes: ['offer'], target: 1 }
    ]
  }
];

const COSMETIC_TITLES = [
  { id: 'first_save', label: 'Opportunity Scout', description: 'Unlock First Find.' },
  { id: 'career_assessment', label: 'Self Discoverer', description: 'Unlock Know Your Direction.' },
  { id: 'first_submission', label: 'Action Taker', description: 'Unlock Out the Door.' },
  { id: 'first_interview', label: 'Conversation Starter', description: 'Unlock On the Radar.' },
  { id: 'first_offer', label: 'Offer Achiever', description: 'Unlock The Offer.' },
  { id: 'streak_30', label: 'Consistency Pro', description: 'Unlock Unstoppable.' },
  { id: 'quest_10', label: 'Quest Runner', description: 'Unlock Quest Runner.' },
  { id: 'well_rounded', label: 'All-Rounder', description: 'Unlock Well Rounded.' }
] as const;

const COSMETIC_FRAMES = [
  { id: 'standard', label: 'Standard', description: 'Your original Maxer profile frame.', unlockXp: 0 },
  { id: 'bronze', label: 'Bronze', description: 'A bronze progression frame.', unlockXp: 250 },
  { id: 'silver', label: 'Silver', description: 'A silver progression frame.', unlockXp: 750 },
  { id: 'gold', label: 'Gold', description: 'A gold progression frame.', unlockXp: 1500 },
  { id: 'prism', label: 'Prism', description: 'A multi-rank progression frame.', unlockXp: 3000 },
  { id: 'legendary', label: 'Legendary', description: 'The highest profile frame.', unlockXp: 7500 }
] as const;

interface ProgressQuestDefinition {
  id: string;
  title: string;
  description: string;
  metric: ProgressQuestMetric;
  category: ProgressQuestCategory;
  target: number;
  rewardXp: number;
}

const QUEST_POOLS: Record<ProgressQuestPeriod, ProgressQuestDefinition[]> = {
  daily: [
    { id: 'daily_scout', title: 'Scout opportunities', description: 'Save two jobs worth reviewing.', metric: 'saved_jobs', category: 'discovery', target: 2, rewardXp: 30 },
    { id: 'daily_tailor', title: 'Make it relevant', description: 'Create one tailored resume or cover letter.', metric: 'documents_created', category: 'preparation', target: 1, rewardXp: 35 },
    { id: 'daily_plan', title: 'Move a career plan forward', description: 'Complete one step in a saved career action plan.', metric: 'career_plan_steps', category: 'career-path', target: 1, rewardXp: 30 },
    { id: 'daily_apply', title: 'Take the next step', description: 'Submit one application you have reviewed.', metric: 'applications', category: 'applications', target: 1, rewardXp: 40 },
    { id: 'daily_explore', title: 'Explore a direction', description: 'Save one career to your private career workspace.', metric: 'careers_saved', category: 'career-path', target: 1, rewardXp: 25 },
  ],
  weekly: [
    { id: 'weekly_shortlist', title: 'Build a shortlist', description: 'Save five useful job opportunities.', metric: 'saved_jobs', category: 'discovery', target: 5, rewardXp: 80 },
    { id: 'weekly_apply', title: 'Build application momentum', description: 'Submit three applications.', metric: 'applications', category: 'applications', target: 3, rewardXp: 120 },
    { id: 'weekly_documents', title: 'Prepare with purpose', description: 'Create two tailored job-search documents.', metric: 'documents_created', category: 'preparation', target: 2, rewardXp: 90 },
    { id: 'weekly_plan', title: 'Build your next path', description: 'Complete four career action-plan steps.', metric: 'career_plan_steps', category: 'career-path', target: 4, rewardXp: 100 },
    { id: 'weekly_explore', title: 'Compare possibilities', description: 'Save two distinct careers to your workspace.', metric: 'careers_saved', category: 'career-path', target: 2, rewardXp: 75 },
  ]
};

const QUEST_EVENT_TYPES: Record<ProgressQuestMetric, ProgressActivityType[]> = {
  saved_jobs: ['job_saved'],
  applications: ['application_applied'],
  documents_created: ['resume_tailored', 'cover_letter_created'],
  career_plan_steps: ['career_plan_step_completed'],
  careers_saved: ['career_saved']
};

function achievementCategory(id: string): ProgressAchievementCategory {
  if (id.startsWith('well_rounded')) return 'career-path';
  if (id.startsWith('streak_') || id.startsWith('active_days_')) return 'consistency';
  if (id.startsWith('quest_')) return 'quests';
  if (id.startsWith('career_') || id.startsWith('careers_') || id.startsWith('plan_steps_')) return 'career-path';
  if (id.startsWith('documents_')) return 'preparation';
  if (id.startsWith('first_interview') || id.startsWith('interviews_') || id.startsWith('first_offer') || id.startsWith('offers_')) return 'outcomes';
  if (id.startsWith('first_application') || id.startsWith('first_submission') || id.startsWith('submitted_')) return 'applications';
  return 'discovery';
}

function achievementRarity(id: string): ProgressAchievementRarity {
  if (id.startsWith('active_days_')) return 'uncommon';
  if (id.endsWith('_250') || id.endsWith('_100') || id.endsWith('_60') || id.endsWith('_50')) return 'legendary';
  if (id.endsWith('_25') || id.endsWith('_30') || id.endsWith('_10')) return 'epic';
  if (id.endsWith('_5') || id.endsWith('_3') || id.startsWith('well_rounded')) return 'rare';
  if (id.startsWith('streak_7')) return 'uncommon';
  return 'common';
}

function dailyBounds(nowMs: number, timezone: string): { start: string; end: string } {
  const today = localDate(nowMs, timezone);
  const [year, month, day] = today.split('-').map(Number);
  const next = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + 1)).toISOString().slice(0, 10);
  return {
    start: dateKeyToUtc(today, timezone).toISOString(),
    end: dateKeyToUtc(next, timezone).toISOString()
  };
}

function questPeriodBounds(period: ProgressQuestPeriod, nowMs: number, timezone: string): { start: string; end: string } {
  return period === 'daily' ? dailyBounds(nowMs, timezone) : periodBounds('weekly', nowMs, timezone);
}

function activeQuestDefinitions(period: ProgressQuestPeriod, nowMs: number, timezone: string): {
  bounds: { start: string; end: string };
  periodKey: string;
  quests: ProgressQuestDefinition[];
} {
  const bounds = questPeriodBounds(period, nowMs, timezone);
  const periodKey = localDate(Date.parse(bounds.start), timezone);
  const dayNumber = Math.floor(Date.parse(periodKey + 'T00:00:00.000Z') / DAY_MS);
  const pool = QUEST_POOLS[period];
  if (!pool.length) throw new Error('The configured progress quest pool is empty.');
  const rotation = period === 'daily' ? dayNumber : Math.floor(dayNumber / 7);
  const start = ((rotation % pool.length) + pool.length) % pool.length;
  const quests = Array.from({ length: 3 }, (_, index) => pool[(start + index) % pool.length])
    .filter((quest): quest is ProgressQuestDefinition => quest !== undefined);
  if (quests.length !== 3) throw new Error('The configured progress quest rotation is incomplete.');
  return { bounds, periodKey, quests };
}

function questProgress(metric: ProgressQuestMetric, bounds: { start: string; end: string }): number {
  const eventTypes = QUEST_EVENT_TYPES[metric];
  const placeholders = eventTypes.map(() => '?').join(',');
  const row = getDatabase().sqlite.prepare(
    'SELECT COUNT(*) AS count FROM progress_events WHERE created_at >= ? AND created_at < ? AND event_type IN (' + placeholders + ')'
  ).get(bounds.start, bounds.end, ...eventTypes) as { count: number };
  return Number(row.count);
}

function progressQuests(period: ProgressQuestPeriod, nowMs: number, timezone: string): ProgressQuest[] {
  const { bounds, periodKey, quests } = activeQuestDefinitions(period, nowMs, timezone);
  return quests.map(quest => {
    const eventKey = 'quest:' + period + ':' + periodKey + ':' + quest.id;
    const completed = getDatabase().sqlite.prepare(
      "SELECT created_at AS createdAt FROM progress_events WHERE event_key=? AND event_type='quest_bonus'"
    ).get(eventKey) as { createdAt: string } | undefined;
    const progress = questProgress(quest.metric, bounds);
    return {
      ...quest,
      period,
      progress,
      percent: Math.min(100, Math.round(progress / quest.target * 100)),
      completedAt: completed?.createdAt ?? null,
      periodEndsAt: bounds.end,
      eventTypes: QUEST_EVENT_TYPES[quest.metric]
    };
  });
}

function syncQuests(notify: boolean, nowMs: number, timezone: string): void {
  for (const period of ['daily', 'weekly'] as const) {
    for (const quest of progressQuests(period, nowMs, timezone)) {
      if (quest.progress < quest.target || quest.completedAt) continue;
      const info = activeQuestDefinitions(period, nowMs, timezone);
      const key = 'quest:' + period + ':' + info.periodKey + ':' + quest.id;
      const createdAt = nowIso(nowMs);
      if (!insertBonus(key, 'quest_bonus', createdAt, quest.rewardXp)) continue;
      if (notify) {
        createUserNotification({
          kind: 'system',
          title: (period === 'daily' ? 'Daily quest completed: ' : 'Weekly quest completed: ') + quest.title,
          body: quest.description + ' +' + quest.rewardXp + ' XP',
          href: '/progress',
          dedupeKey: 'progress-quest:' + key
        });
      }
    }
  }
}


function nowIso(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString();
}

function validTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format();
    return timezone.length <= 80;
  } catch {
    return false;
  }
}

function localDate(nowMs: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(nowMs));
  const value = (name: string) => parts.find(part => part.type === name)?.value ?? '';
  return value('year') + '-' + value('month') + '-' + value('day');
}

function dateKeyToUtc(dateKey: string, timezone: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  const target = Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(target));
  const value = (name: string) => Number(parts.find(part => part.type === name)?.value ?? 0);
  const represented = Date.UTC(value('year'), value('month') - 1, value('day'), value('hour'), value('minute'), value('second'));
  return new Date(target - (represented - target));
}

function periodBounds(period: ProgressPeriod, nowMs: number, timezone: string): { start: string; end: string } {
  const today = localDate(nowMs, timezone);
  const [year, month, day] = today.split('-').map(Number);
  const current = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1));
  let startDate: Date;
  let endDate: Date;
  if (period === 'weekly') {
    const sinceMonday = (current.getUTCDay() + 6) % 7;
    startDate = new Date(current.getTime() - sinceMonday * DAY_MS);
    endDate = new Date(startDate.getTime() + 7 * DAY_MS);
  } else if (period === 'monthly') {
    startDate = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, 1));
    endDate = new Date(Date.UTC(year ?? 1970, month ?? 1, 1));
  } else {
    startDate = new Date(Date.UTC(year ?? 1970, 0, 1));
    endDate = new Date(Date.UTC((year ?? 1970) + 1, 0, 1));
  }
  const asKey = (date: Date) => date.toISOString().slice(0, 10);
  return {
    start: dateKeyToUtc(asKey(startDate), timezone).toISOString(),
    end: dateKeyToUtc(asKey(endDate), timezone).toISOString()
  };
}

function ensureProgressDefaults(): void {
  const client = getDatabase().sqlite;
  const timestamp = nowIso();
  client.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(timestamp, timestamp);
  const insert = client.prepare(
    'INSERT OR IGNORE INTO progress_goals (period, metric, target, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  );
  for (const goal of GOAL_DEFAULTS) insert.run(goal.period, goal.metric, goal.target, timestamp, timestamp);
}

function eventCount(metric: ProgressMetric, start: string, end: string): number {
  const sql = metric === 'documents_created'
    ? "SELECT COUNT(*) AS count FROM progress_events WHERE event_type IN ('resume_tailored','cover_letter_created') AND created_at >= ? AND created_at < ?"
    : metric === 'applications'
      ? "SELECT COUNT(*) AS count FROM progress_events WHERE event_type = 'application_applied' AND created_at >= ? AND created_at < ?"
      : "SELECT COUNT(*) AS count FROM progress_events WHERE event_type = 'job_saved' AND created_at >= ? AND created_at < ?";
  return Number((getDatabase().sqlite.prepare(sql).get(start, end) as { count: number }).count);
}

function getActivityRows(start: string): Array<{ createdAt: string; eventType: string }> {
  return getDatabase().sqlite.prepare(
    "SELECT created_at AS createdAt, event_type AS eventType FROM progress_events WHERE event_type NOT IN ('achievement_bonus','goal_bonus','quest_bonus','chapter_bonus') AND created_at >= ? ORDER BY created_at DESC"
  ).all(start) as Array<{ createdAt: string; eventType: string }>;
}

function bestStreakFromActivity(nowMs: number, timezone: string): number {
  const days = [...new Set(getActivityRows(new Date(0).toISOString())
    .map(row => localDate(Date.parse(row.createdAt), timezone)))].toSorted();
  let best = 0;
  let current = 0;
  let previous = '';
  for (const day of days) {
    const prior = previous ? new Date(dateKeyToUtc(previous, 'UTC').getTime() + DAY_MS).toISOString().slice(0, 10) : '';
    current = day === prior ? current + 1 : 1;
    best = Math.max(best, current);
    previous = day;
  }
  return Math.max(best, streakFromActivityDays(activityDays(nowMs, timezone), localDate(nowMs, timezone)));
}

function streakFromActivityDays(days: string[], today: string): number {
  const set = new Set(days);
  const yesterdayDate = new Date(dateKeyToUtc(today, 'UTC').getTime() - DAY_MS).toISOString().slice(0, 10);
  if (!set.has(today) && !set.has(yesterdayDate)) return 0;
  let streak = 0;
  let cursor = set.has(today) ? today : yesterdayDate;
  while (set.has(cursor)) {
    streak++;
    const date = new Date(dateKeyToUtc(cursor, 'UTC').getTime() - DAY_MS);
    cursor = date.toISOString().slice(0, 10);
  }
  return streak;
}

function activityDays(nowMs: number, timezone: string): string[] {
  const rows = getActivityRows(new Date(nowMs - 370 * DAY_MS).toISOString());
  return [...new Set(rows.map(row => localDate(Date.parse(row.createdAt), timezone)))].toSorted().toReversed();
}

function insertBonus(
  eventKey: string,
  eventType: 'achievement_bonus' | 'goal_bonus' | 'quest_bonus' | 'chapter_bonus',
  createdAt: string,
  points = EVENT_POINTS[eventType]
): boolean {
  return getDatabase().sqlite.prepare(
    'INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(randomUUID(), eventKey, eventType, points, createdAt).changes === 1;
}

function campaignCounts(): Record<string, number> {
  const rows = getDatabase().sqlite.prepare(
    "SELECT event_type AS eventType, COUNT(*) AS count FROM progress_events WHERE event_type NOT IN ('achievement_bonus','goal_bonus','quest_bonus','chapter_bonus') GROUP BY event_type"
  ).all() as Array<{ eventType: string; count: number }>;
  return Object.fromEntries(rows.map(row => [row.eventType, Number(row.count)]));
}

function chapterComplete(chapter: CareerCampaignChapterDefinition, counts: Record<string, number>): boolean {
  return chapter.steps.every(step => step.eventTypes.reduce((total, type) => total + (counts[type] ?? 0), 0) >= step.target);
}

function syncCareerCampaign(notify: boolean, nowMs: number): void {
  const counts = campaignCounts();
  const client = getDatabase().sqlite;
  let previousChapterComplete = true;
  for (const chapter of CAREER_CAMPAIGN) {
    const completed = client.prepare(
      "SELECT created_at AS completedAt FROM progress_events WHERE event_key=? AND event_type='chapter_bonus'"
    ).get('chapter:' + chapter.id) as { completedAt: string } | undefined;
    if (!completed && previousChapterComplete && chapterComplete(chapter, counts)) {
      const createdAt = nowIso(nowMs);
      const inserted = insertBonus('chapter:' + chapter.id, 'chapter_bonus', createdAt, chapter.rewardXp);
      if (inserted && notify) {
        createUserNotification({
          kind: 'system',
          title: 'Career chapter completed: ' + chapter.title,
          body: chapter.description + ' +' + chapter.rewardXp + ' XP',
          href: '/progress',
          dedupeKey: 'career-chapter:' + chapter.id
        });
      }
      previousChapterComplete = inserted || Boolean(completed);
    } else {
      previousChapterComplete = Boolean(completed);
    }
  }
}

function careerCampaignSnapshot(): ProgressCareerCampaign {
  const counts = campaignCounts();
  const client = getDatabase().sqlite;
  let previousChapterComplete = true;
  const chapters = CAREER_CAMPAIGN.map(chapter => {
    const completed = client.prepare(
      "SELECT created_at AS completedAt FROM progress_events WHERE event_key=? AND event_type='chapter_bonus'"
    ).get('chapter:' + chapter.id) as { completedAt: string } | undefined;
    const steps = chapter.steps.map(step => {
      const progress = Math.min(step.target, step.eventTypes.reduce((total, type) => total + (counts[type] ?? 0), 0));
      return {
        id: step.id,
        label: step.label,
        progress,
        target: step.target,
        percent: Math.min(100, Math.round(progress / step.target * 100)),
        completed: progress >= step.target
      };
    });
    const locked = !previousChapterComplete;
    const isComplete = Boolean(completed);
    const result = {
      id: chapter.id,
      title: chapter.title,
      description: chapter.description,
      steps,
      progress: steps.filter(step => step.completed).length,
      totalSteps: steps.length,
      percent: Math.round(steps.filter(step => step.completed).length / steps.length * 100),
      rewardXp: chapter.rewardXp,
      locked,
      completedAt: completed?.completedAt ?? null
    };
    previousChapterComplete = isComplete;
    return result;
  });
  return {
    title: 'The career journey',
    description: 'A long-form campaign that follows the real job-search process. Chapters do not expire, and the offer chapter is optional.',
    chapters,
    completedChapters: chapters.filter(chapter => chapter.completedAt !== null).length,
    currentChapterId: chapters.find(chapter => !chapter.locked && chapter.completedAt === null)?.id ?? null
  };
}

function progressCosmetics(totalXp: number): ProgressCosmetics {
  const client = getDatabase().sqlite;
  const row = client.prepare(
    'SELECT progress_equipped_title AS titleId, progress_equipped_frame AS frameId FROM preferences WHERE id=1'
  ).get() as { titleId: string | null; frameId: string } | undefined;
  const unlockedAchievements = new Set((client.prepare(
    'SELECT achievement_id AS id FROM progress_achievements'
  ).all() as Array<{ id: string }>).map(item => item.id));
  const titles = COSMETIC_TITLES.map(title => ({
    ...title,
    unlocked: unlockedAchievements.has(title.id)
  }));
  const frames = COSMETIC_FRAMES.map(frame => ({
    ...frame,
    unlocked: totalXp >= frame.unlockXp
  }));
  const equippedTitle = titles.find(title => title.id === row?.titleId && title.unlocked);
  const equippedFrame = frames.find(frame => frame.id === row?.frameId && frame.unlocked) ?? frames[0];
  if (!equippedFrame) throw new Error('No profile frames are configured.');
  return {
    equippedTitleId: equippedTitle?.id ?? null,
    equippedTitle: equippedTitle?.label ?? null,
    equippedFrameId: equippedFrame.id,
    titles,
    frames
  };
}

function syncAchievements(notify: boolean, nowMs: number, timezone: string): void {
  const client = getDatabase().sqlite;
  const rows = client.prepare(
    "SELECT event_type AS eventType, COUNT(*) AS count FROM progress_events WHERE event_type NOT IN ('achievement_bonus','goal_bonus') GROUP BY event_type"
  ).all() as Array<{ eventType: string; count: number }>;
  const counts = Object.fromEntries(rows.map(row => [row.eventType, Number(row.count)]));
  const today = localDate(nowMs, timezone);
  const days = activityDays(nowMs, timezone);
  const streak = streakFromActivityDays(days, today);
  const activeDays = days.filter(day => day >= localDate(nowMs - 29 * DAY_MS, timezone) && day <= today).length;
  for (const achievement of ACHIEVEMENT_RULES) {
    if (!achievement.reached(counts, streak, activeDays)) continue;
    const unlockedAt = nowIso(nowMs);
    const unlocked = client.prepare(
      'INSERT OR IGNORE INTO progress_achievements (achievement_id, unlocked_at) VALUES (?, ?)'
    ).run(achievement.id, unlockedAt);
    if (unlocked.changes !== 1) continue;
    const rarity = achievementRarity(achievement.id);
    const rewardXp = rarity === 'legendary' ? 150 : rarity === 'epic' ? 75 : rarity === 'rare' ? 50 : rarity === 'uncommon' ? 35 : 25;
    insertBonus('achievement:' + achievement.id, 'achievement_bonus', unlockedAt, rewardXp);
    if (notify) {
      createUserNotification({
        kind: 'system',
        title: 'Achievement unlocked: ' + achievement.title,
        body: achievement.description + ' +' + rewardXp + ' XP',
        href: '/progress',
        dedupeKey: 'achievement-unlocked:' + achievement.id
      });
    }
  }
}

function syncCompletedGoals(notify: boolean, nowMs: number, timezone: string): void {
  const client = getDatabase().sqlite;
  const goals = client.prepare('SELECT period, metric, target FROM progress_goals').all() as ProgressGoalInput[];
  for (const goal of goals) {
    if (goal.target <= 0) continue;
    const bounds = periodBounds(goal.period, nowMs, timezone);
    if (eventCount(goal.metric, bounds.start, bounds.end) < goal.target) continue;
    const dateKey = bounds.start.slice(0, 10);
    const completionKey = goal.period + ':' + goal.metric + ':' + dateKey;
    const inserted = client.prepare(
      'INSERT OR IGNORE INTO progress_goal_completions (completion_key, period, metric, period_start, completed_at) VALUES (?, ?, ?, ?, ?)'
    ).run(completionKey, goal.period, goal.metric, bounds.start, nowIso(nowMs));
    if (inserted.changes !== 1) continue;
    insertBonus('goal:' + completionKey, 'goal_bonus', nowIso(nowMs));
    if (notify) {
      createUserNotification({
        kind: 'system',
        title: goal.period.charAt(0).toUpperCase() + goal.period.slice(1) + ' goal completed',
        body: GOAL_LABELS[goal.metric] + ': ' + goal.target + ' · +' + EVENT_POINTS.goal_bonus + ' XP',
        href: '/progress',
        dedupeKey: 'goal-completed:' + completionKey
      });
    }
  }
}

function reminderSettings(): ProgressReminderSettings {
  ensureProgressDefaults();
  const row = getDatabase().sqlite.prepare(
    'SELECT progress_reminders_enabled AS enabled, progress_reminder_frequency AS frequency, progress_reminder_time AS time, progress_reminder_timezone AS timezone FROM preferences WHERE id = 1'
  ).get() as { enabled: number; frequency: string; time: string; timezone: string } | undefined;
  return {
    enabled: row?.enabled === 1,
    frequency: row?.frequency === 'daily' || row?.frequency === 'monthly' ? row.frequency : 'weekly',
    time: row?.time ?? '18:00',
    timezone: row?.timezone ?? 'America/Chicago'
  };
}

export function updateProgressCosmetics(input: ProgressCosmeticInput): ProgressSnapshot {
  ensureProgressDefaults();
  const settings = reminderSettings();
  const nowMs = Date.now();
  syncCareerCampaign(false, nowMs);
  syncQuests(false, nowMs, settings.timezone);
  syncAchievements(false, nowMs, settings.timezone);
  syncCompletedGoals(false, nowMs, settings.timezone);
  if (input.titleId !== null && !COSMETIC_TITLES.some(title => title.id === input.titleId)) {
    throw new Error('Choose a title from your unlocked collection.');
  }
  if (!COSMETIC_FRAMES.some(frame => frame.id === input.frameId)) {
    throw new Error('Choose a valid profile frame.');
  }
  const client = getDatabase().sqlite;
  const totalXp = Number((client.prepare('SELECT COALESCE(SUM(points), 0) AS total FROM progress_events').get() as { total: number }).total);
  if (input.titleId && !client.prepare('SELECT 1 FROM progress_achievements WHERE achievement_id=?').get(input.titleId)) {
    throw new Error('That title has not been unlocked yet.');
  }
  const frame = COSMETIC_FRAMES.find(item => item.id === input.frameId);
  if (!frame) throw new Error('Choose a valid profile frame.');
  if (totalXp < frame.unlockXp) throw new Error('Earn ' + frame.unlockXp.toLocaleString() + ' XP to unlock that frame.');
  client.prepare(
    'UPDATE preferences SET progress_equipped_title=?,progress_equipped_frame=?,updated_at=? WHERE id=1'
  ).run(input.titleId, input.frameId, nowIso());
  return getProgressSnapshot();
}

export function recordProgressEvent(type: ProgressActivityType, eventKey: string): boolean {
  const points = EVENT_POINTS[type];
  if (!points || !eventKey.trim() || eventKey.length > 240) return false;
  ensureProgressDefaults();
  const settings = reminderSettings();
  const beforeEventMs = Date.now();
  syncCareerCampaign(false, beforeEventMs);
  syncQuests(false, beforeEventMs, settings.timezone);
  syncAchievements(false, beforeEventMs, settings.timezone);
  syncCompletedGoals(false, beforeEventMs, settings.timezone);
  const result = getDatabase().sqlite.prepare(
    'INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(randomUUID(), eventKey, type, points, nowIso());
  if (result.changes !== 1) return false;
  const nowMs = Date.now();
  syncCareerCampaign(true, nowMs);
  syncQuests(true, nowMs, settings.timezone);
  syncAchievements(true, nowMs, settings.timezone);
  syncCompletedGoals(true, nowMs, settings.timezone);
  return true;
}


function journeyMastery(stats: ProgressJourneyStats): ProgressJourneyMastery[] {
  const tiers = [
    { threshold: 0, title: 'Getting started' },
    { threshold: 5, title: 'Explorer' },
    { threshold: 15, title: 'Builder' },
    { threshold: 30, title: 'Specialist' },
    { threshold: 60, title: 'Expert' }
  ];
  return (Object.entries(stats) as Array<[keyof ProgressJourneyStats, number]>).map(([domain, actions]) => {
    const current = tiers.toReversed().find(tier => actions >= tier.threshold) ?? tiers[0];
    if (!current) throw new Error('No career mastery tiers are configured.');
    const next = tiers.find(tier => tier.threshold > actions) ?? null;
    const previousThreshold = current.threshold;
    return {
      domain,
      title: current.title,
      actions,
      nextTitle: next?.title ?? null,
      nextThreshold: next?.threshold ?? null,
      percent: next ? Math.min(100, Math.round((actions - previousThreshold) / (next.threshold - previousThreshold) * 100)) : 100
    };
  });
}

export function getProgressSnapshot(nowMs = Date.now()): ProgressSnapshot {
  ensureProgressDefaults();
  const settings = reminderSettings();
  syncCareerCampaign(false, nowMs);
  syncQuests(false, nowMs, settings.timezone);
  syncAchievements(false, nowMs, settings.timezone);
  syncCompletedGoals(false, nowMs, settings.timezone);
  const client = getDatabase().sqlite;
  const totalXp = Number((client.prepare('SELECT COALESCE(SUM(points), 0) AS total FROM progress_events').get() as { total: number }).total);
  const level = Math.floor(totalXp / LEVEL_XP) + 1;
  const xpForNextLevel = level * LEVEL_XP;
  const days = activityDays(nowMs, settings.timezone);
  const today = localDate(nowMs, settings.timezone);
  const calendarAnchor = new Date(today + 'T00:00:00.000Z').getTime();
  const recentActivity = getActivityRows(new Date(nowMs - 31 * DAY_MS).toISOString());
  const activityCounts = new Map<string, number>();
  for (const event of recentActivity) {
    const date = localDate(Date.parse(event.createdAt), settings.timezone);
    activityCounts.set(date, (activityCounts.get(date) ?? 0) + 1);
  }
  const calendar = Array.from({ length: 28 }, (_, index) => {
    const date = new Date(calendarAnchor - (27 - index) * DAY_MS).toISOString().slice(0, 10);
    return { date, count: activityCounts.get(date) ?? 0 };
  });
  const goals = (client.prepare(
    "SELECT period, metric, target FROM progress_goals ORDER BY CASE period WHEN 'weekly' THEN 0 WHEN 'monthly' THEN 1 ELSE 2 END, CASE metric WHEN 'applications' THEN 0 WHEN 'saved_jobs' THEN 1 ELSE 2 END"
  ).all() as Array<{ period: ProgressPeriod; metric: ProgressMetric; target: number }>).map(goal => {
    const bounds = periodBounds(goal.period, nowMs, settings.timezone);
    const progress = eventCount(goal.metric, bounds.start, bounds.end);
    return {
      ...goal,
      label: GOAL_LABELS[goal.metric],
      progress,
      percent: goal.target ? Math.min(100, Math.round(progress / goal.target * 100)) : 0,
      periodStart: bounds.start,
      periodEnd: bounds.end
    };
  });
  const achievementRows = client.prepare(
    'SELECT achievement_id AS id, unlocked_at AS unlockedAt FROM progress_achievements'
  ).all() as Array<{ id: string; unlockedAt: string }>;
  const unlockedAt = new Map(achievementRows.map(row => [row.id, row.unlockedAt]));
  const achievements = ACHIEVEMENT_RULES.map(achievement => {
    const rarity = achievementRarity(achievement.id);
    return {
      id: achievement.id,
      title: achievement.title,
      description: achievement.description,
      icon: achievement.icon,
      category: achievementCategory(achievement.id),
      rarity,
      rewardXp: rarity === 'legendary' ? 150 : rarity === 'epic' ? 75 : rarity === 'rare' ? 50 : rarity === 'uncommon' ? 35 : 25,
      unlockedAt: unlockedAt.get(achievement.id) ?? null
    };
  });
  const recentRows = client.prepare(
    'SELECT id, event_type AS eventType, points, created_at AS createdAt FROM progress_events ORDER BY created_at DESC LIMIT 20'
  ).all() as Array<{ id: string; eventType: string; points: number; createdAt: string }>;
  const recentEvents = recentRows.map(row => ({
    id: row.id,
    label: EVENT_LABELS[row.eventType] ?? 'Progress recorded',
    points: Number(row.points),
    createdAt: row.createdAt
  }));
  const rank = RANK_TIERS.toReversed().find(item => totalXp >= item.xp) ?? RANK_TIERS[0];
  if (!rank) throw new Error('No progress ranks are configured.');
  const nextRank = RANK_TIERS.find(item => item.xp > totalXp) ?? null;
  const lifetimeEventRows = client.prepare(
    "SELECT event_type AS eventType, COUNT(*) AS count FROM progress_events WHERE event_type NOT IN ('achievement_bonus','goal_bonus') GROUP BY event_type"
  ).all() as Array<{ eventType: string; count: number }>;
  const lifetimeCounts = Object.fromEntries(lifetimeEventRows.map(row => [row.eventType, Number(row.count)]));
  const lifetimeActions = Object.entries(lifetimeCounts).filter(([type]) => type !== 'quest_bonus' && type !== 'chapter_bonus')
    .reduce((sum, [, count]) => sum + count, 0);
  const questsCompleted = Number((client.prepare("SELECT COUNT(*) AS count FROM progress_events WHERE event_type='quest_bonus'").get() as { count: number }).count);
  const week = periodBounds('weekly', nowMs, settings.timezone);
  const xpThisWeek = Number((client.prepare(
    'SELECT COALESCE(SUM(points),0) AS total FROM progress_events WHERE created_at >= ? AND created_at < ?'
  ).get(week.start, week.end) as { total: number }).total);
  const journeyStats: ProgressJourneyStats = {
    discovery: (lifetimeCounts.job_saved ?? 0) + (lifetimeCounts.career_saved ?? 0) + (lifetimeCounts.career_assessment_completed ?? 0),
    preparation: (lifetimeCounts.resume_tailored ?? 0) + (lifetimeCounts.cover_letter_created ?? 0) + (lifetimeCounts.career_plan_step_completed ?? 0),
    applications: (lifetimeCounts.application_created ?? 0) + (lifetimeCounts.application_applied ?? 0),
    outcomes: (lifetimeCounts.interview ?? 0) + (lifetimeCounts.offer ?? 0)
  };
  return {
    totalXp,
    careerCampaign: careerCampaignSnapshot(),
    cosmetics: progressCosmetics(totalXp),
    level,
    rankTitle: rank.title,
    nextRank,
    xpIntoLevel: totalXp - (level - 1) * LEVEL_XP,
    xpForNextLevel,
    streakDays: streakFromActivityDays(days, today),
    bestStreakDays: bestStreakFromActivity(nowMs, settings.timezone),
    activeDays30: days.filter(day => day >= new Date(calendarAnchor - 29 * DAY_MS).toISOString().slice(0, 10) && day <= today).length,
    lifetimeActions,
    questsCompleted,
    xpThisWeek,
    journeyStats,
    journeyMastery: journeyMastery(journeyStats),
    dailyQuests: progressQuests('daily', nowMs, settings.timezone),
    weeklyQuests: progressQuests('weekly', nowMs, settings.timezone),
    activityCalendar: calendar,
    goals,
    achievements,
    unlockedAchievements: achievements.filter(achievement => achievement.unlockedAt !== null).length,
    recentEvents,
    reminders: settings
  };
}

export function updateProgressConfiguration(input: ProgressConfigurationInput): ProgressSnapshot {
  ensureProgressDefaults();
  const expected = new Set(GOAL_DEFAULTS.map(goal => goal.period + ':' + goal.metric));
  const supplied = new Set(input.goals.map(goal => goal.period + ':' + goal.metric));
  if (input.goals.length !== expected.size || supplied.size !== expected.size || [...expected].some(key => !supplied.has(key))) {
    throw new Error('Provide one goal for every period and activity.');
  }
  if (input.goals.some(goal => !Number.isSafeInteger(goal.target) || goal.target < 0 || goal.target > 1000)) {
    throw new Error('Goal targets must be whole numbers between 0 and 1,000.');
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.reminders.time) || !validTimezone(input.reminders.timezone)) {
    throw new Error('Choose a valid reminder time and time zone.');
  }
  const client = getDatabase().sqlite;
  const timestamp = nowIso();
  client.transaction(() => {
    const saveGoal = client.prepare(
      'INSERT INTO progress_goals (period, metric, target, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(period, metric) DO UPDATE SET target = excluded.target, updated_at = excluded.updated_at'
    );
    for (const goal of input.goals) saveGoal.run(goal.period, goal.metric, goal.target, timestamp, timestamp);
    client.prepare(
      'UPDATE preferences SET progress_reminders_enabled = ?, progress_reminder_frequency = ?, progress_reminder_time = ?, progress_reminder_timezone = ?, progress_reminder_last_key = NULL, updated_at = ? WHERE id = 1'
    ).run(input.reminders.enabled ? 1 : 0, input.reminders.frequency, input.reminders.time, input.reminders.timezone, timestamp);
  })();
  const result = getProgressSnapshot();
  syncCompletedGoals(false, Date.now(), input.reminders.timezone);
  return result;
}

export function dispatchProgressReminder(nowMs = Date.now()): boolean {
  const settings = reminderSettings();
  if (!settings.enabled || !validTimezone(settings.timezone)) return false;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: settings.timezone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(nowMs));
  const part = (type: string) => parts.find(value => value.type === type)?.value ?? '';
  const dateKey = part('year') + '-' + part('month') + '-' + part('day');
  const minuteKey = part('hour') + ':' + part('minute');
  if (minuteKey < settings.time) return false;
  if (settings.frequency === 'weekly' && part('weekday') !== 'Mon') return false;
  if (settings.frequency === 'monthly' && part('day') !== '01') return false;
  const reminderKey = settings.frequency + ':' + dateKey;
  const client = getDatabase().sqlite;
  const reserved = client.transaction(() => {
    const row = client.prepare('SELECT progress_reminder_last_key AS lastKey FROM preferences WHERE id = 1').get() as { lastKey: string | null } | undefined;
    if (row?.lastKey === reminderKey) return false;
    return client.prepare(
      'UPDATE preferences SET progress_reminder_last_key = ?, updated_at = ? WHERE id = 1 AND progress_reminder_last_key IS ?'
    ).run(reminderKey, nowIso(nowMs), row?.lastKey ?? null).changes === 1;
  }).immediate();
  if (!reserved) return false;
  const snapshot = getProgressSnapshot(nowMs);
  const incomplete = snapshot.goals.filter(goal => goal.target > 0 && goal.progress < goal.target);
  const summary = incomplete.length
    ? incomplete.slice(0, 3).map(goal => goal.label + ': ' + goal.progress + '/' + goal.target).join(' · ')
    : 'You have reached every active goal. Celebrate the progress or set a new target.';
  createUserNotification({
    kind: 'system',
    title: 'Your Maxer goal check-in',
    body: summary + ' Take one small step to keep your momentum going.',
    href: '/progress',
    dedupeKey: 'goal-reminder:' + reminderKey
  });
  return true;
}
