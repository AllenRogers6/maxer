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
  | 'cover_letter_created';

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

export interface ProgressSnapshot {
  totalXp: number;
  level: number;
  rankTitle: string;
  xpIntoLevel: number;
  xpForNextLevel: number;
  streakDays: number;
  activeDays30: number;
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
  unlockedAt: string | null;
}

const DAY_MS = 86400000;
const LEVEL_XP = 250;
const EVENT_POINTS: Record<ProgressActivityType | 'achievement_bonus' | 'goal_bonus', number> = {
  job_saved: 8,
  application_created: 10,
  application_applied: 50,
  interview: 80,
  offer: 200,
  resume_tailored: 15,
  cover_letter_created: 10,
  achievement_bonus: 25,
  goal_bonus: 25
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
  achievement_bonus: 'Achievement unlocked',
  goal_bonus: 'Goal completed'
};

const ACHIEVEMENT_RULES: Array<{
  id: string;
  title: string;
  description: string;
  icon: string;
  reached: (counts: Record<string, number>, streak: number) => boolean;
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
  { id: 'streak_30', title: 'Unstoppable', description: 'Build a 30-day activity streak.', icon: '♛', reached: (_c, streak) => streak >= 30 }
];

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
    "SELECT created_at AS createdAt, event_type AS eventType FROM progress_events WHERE event_type NOT IN ('achievement_bonus','goal_bonus') AND created_at >= ? ORDER BY created_at DESC"
  ).all(start) as Array<{ createdAt: string; eventType: string }>;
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
  return [...new Set(rows.map(row => localDate(Date.parse(row.createdAt), timezone)))].sort().reverse();
}

function insertBonus(eventKey: string, eventType: 'achievement_bonus' | 'goal_bonus', createdAt: string): void {
  getDatabase().sqlite.prepare(
    'INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(randomUUID(), eventKey, eventType, EVENT_POINTS[eventType], createdAt);
}

function syncAchievements(notify: boolean, nowMs: number, timezone: string): void {
  const client = getDatabase().sqlite;
  const rows = client.prepare(
    "SELECT event_type AS eventType, COUNT(*) AS count FROM progress_events WHERE event_type NOT IN ('achievement_bonus','goal_bonus') GROUP BY event_type"
  ).all() as Array<{ eventType: string; count: number }>;
  const counts = Object.fromEntries(rows.map(row => [row.eventType, Number(row.count)]));
  const today = localDate(nowMs, timezone);
  const streak = streakFromActivityDays(activityDays(nowMs, timezone), today);
  for (const achievement of ACHIEVEMENT_RULES) {
    if (!achievement.reached(counts, streak)) continue;
    const unlockedAt = nowIso(nowMs);
    const unlocked = client.prepare(
      'INSERT OR IGNORE INTO progress_achievements (achievement_id, unlocked_at) VALUES (?, ?)'
    ).run(achievement.id, unlockedAt);
    if (unlocked.changes !== 1) continue;
    insertBonus('achievement:' + achievement.id, 'achievement_bonus', unlockedAt);
    if (notify) {
      createUserNotification({
        kind: 'system',
        title: 'Achievement unlocked: ' + achievement.title,
        body: achievement.description + ' +' + EVENT_POINTS.achievement_bonus + ' XP',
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
        title: goal.period[0]!.toUpperCase() + goal.period.slice(1) + ' goal completed',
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

export function recordProgressEvent(type: ProgressActivityType, eventKey: string): boolean {
  const points = EVENT_POINTS[type];
  if (!points || !eventKey.trim() || eventKey.length > 240) return false;
  ensureProgressDefaults();
  const settings = reminderSettings();
  syncAchievements(false, Date.now(), settings.timezone);
  syncCompletedGoals(false, Date.now(), settings.timezone);
  const result = getDatabase().sqlite.prepare(
    'INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(randomUUID(), eventKey, type, points, nowIso());
  if (result.changes !== 1) return false;
  const nowMs = Date.now();
  syncAchievements(true, nowMs, settings.timezone);
  syncCompletedGoals(true, nowMs, settings.timezone);
  return true;
}

export function getProgressSnapshot(nowMs = Date.now()): ProgressSnapshot {
  ensureProgressDefaults();
  const settings = reminderSettings();
  syncAchievements(false, nowMs, settings.timezone);
  syncCompletedGoals(false, nowMs, settings.timezone);
  const client = getDatabase().sqlite;
  const totalXp = Number((client.prepare('SELECT COALESCE(SUM(points), 0) AS total FROM progress_events').get() as { total: number }).total);
  const level = Math.floor(totalXp / LEVEL_XP) + 1;
  const xpForNextLevel = level * LEVEL_XP;
  const days = activityDays(nowMs, settings.timezone);
  const today = localDate(nowMs, settings.timezone);
  const calendarStart = new Date(dateKeyToUtc(today, settings.timezone).getTime() - 27 * DAY_MS);
  const calendar = Array.from({ length: 28 }, (_, index) => {
    const date = new Date(calendarStart.getTime() + index * DAY_MS).toISOString().slice(0, 10);
    const key = localDate(dateKeyToUtc(date, settings.timezone).getTime(), settings.timezone);
    return { date: key, count: days.includes(key) ? 1 : 0 };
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
      percent: goal.target ? Math.min(100, Math.round(progress / goal.target * 100)) : 100,
      periodStart: bounds.start,
      periodEnd: bounds.end
    };
  });
  const achievementRows = client.prepare(
    'SELECT achievement_id AS id, unlocked_at AS unlockedAt FROM progress_achievements'
  ).all() as Array<{ id: string; unlockedAt: string }>;
  const unlockedAt = new Map(achievementRows.map(row => [row.id, row.unlockedAt]));
  const achievements = ACHIEVEMENT_RULES.map(achievement => ({
    id: achievement.id,
    title: achievement.title,
    description: achievement.description,
    icon: achievement.icon,
    unlockedAt: unlockedAt.get(achievement.id) ?? null
  }));
  const recentRows = client.prepare(
    'SELECT id, event_type AS eventType, points, created_at AS createdAt FROM progress_events ORDER BY created_at DESC LIMIT 12'
  ).all() as Array<{ id: string; eventType: string; points: number; createdAt: string }>;
  const recentEvents = recentRows.map(row => ({
    id: row.id,
    label: EVENT_LABELS[row.eventType] ?? 'Progress recorded',
    points: Number(row.points),
    createdAt: row.createdAt
  }));
  const rankTitle = totalXp >= 5000 ? 'Career Champion'
    : totalXp >= 3000 ? 'Offer Magnet'
      : totalXp >= 1500 ? 'Interview Contender'
        : totalXp >= 750 ? 'Application Ace'
          : totalXp >= 250 ? 'Momentum Builder'
            : totalXp >= 75 ? 'Job Scout' : 'Career Starter';
  return {
    totalXp,
    level,
    rankTitle,
    xpIntoLevel: totalXp - (level - 1) * LEVEL_XP,
    xpForNextLevel,
    streakDays: streakFromActivityDays(days, today),
    activeDays30: days.filter(day => day >= localDate(nowMs - 29 * DAY_MS, settings.timezone) && day <= today).length,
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
