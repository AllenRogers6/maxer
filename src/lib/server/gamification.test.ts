import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  dispatchProgressReminder,
  getProgressSnapshot,
  recordProgressEvent,
  updateProgressConfiguration,
  updateProgressCosmetics
} from './gamification.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-progress-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

beforeEach(() => {
  const client = getDatabase().sqlite;
  client.prepare('DELETE FROM progress_events').run();
  client.prepare('DELETE FROM progress_achievements').run();
  client.prepare('DELETE FROM progress_goal_completions').run();
  client.prepare('DELETE FROM notifications').run();
  client.prepare("UPDATE progress_goals SET target = CASE period || ':' || metric WHEN 'weekly:applications' THEN 3 WHEN 'weekly:saved_jobs' THEN 5 WHEN 'weekly:documents_created' THEN 1 WHEN 'monthly:applications' THEN 12 WHEN 'monthly:saved_jobs' THEN 20 WHEN 'monthly:documents_created' THEN 4 WHEN 'yearly:applications' THEN 120 WHEN 'yearly:saved_jobs' THEN 240 ELSE 48 END").run();
  client.prepare("UPDATE preferences SET progress_reminders_enabled = 0, progress_reminder_frequency = 'weekly', progress_reminder_time = '18:00', progress_reminder_timezone = 'America/Chicago', progress_reminder_last_key = NULL, progress_equipped_title = NULL, progress_equipped_frame = 'standard' WHERE id = 1").run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

const defaultGoals = [
  { period: 'weekly' as const, metric: 'applications' as const, target: 3 },
  { period: 'weekly' as const, metric: 'saved_jobs' as const, target: 5 },
  { period: 'weekly' as const, metric: 'documents_created' as const, target: 1 },
  { period: 'monthly' as const, metric: 'applications' as const, target: 12 },
  { period: 'monthly' as const, metric: 'saved_jobs' as const, target: 20 },
  { period: 'monthly' as const, metric: 'documents_created' as const, target: 4 },
  { period: 'yearly' as const, metric: 'applications' as const, target: 120 },
  { period: 'yearly' as const, metric: 'saved_jobs' as const, target: 240 },
  { period: 'yearly' as const, metric: 'documents_created' as const, target: 48 }
];

describe('job-search progression', () => {
  it('awards XP once and unlocks achievements without repeat farming', () => {
    expect(recordProgressEvent('job_saved', 'job-saved:posting-1')).toBe(true);
    expect(recordProgressEvent('job_saved', 'job-saved:posting-1')).toBe(false);
    const snapshot = getProgressSnapshot();
    expect(snapshot.totalXp).toBe(33);
    expect(snapshot.unlockedAchievements).toBe(1);
    expect(snapshot.achievements.find(item => item.id === 'first_save')?.unlockedAt).not.toBeNull();
    expect(snapshot.journeyStats.discovery).toBe(1);
    expect(snapshot.journeyMastery.find(item => item.domain === 'discovery')).toMatchObject({ title: 'Getting started', actions: 1, nextTitle: 'Explorer', percent: 20 });
    expect(snapshot.lifetimeActions).toBe(1);
    expect(snapshot.activityCalendar.at(-1)?.count).toBe(1);
    expect(snapshot.bestStreakDays).toBeGreaterThanOrEqual(1);
    expect(snapshot.nextRank?.xp).toBeGreaterThan(snapshot.totalXp);
  });

  it('advances domain mastery from meaningful career actions without granting extra XP', () => {
    for (let index = 0; index < 5; index++) recordProgressEvent('job_saved', 'mastery-save-' + index);
    const snapshot = getProgressSnapshot();
    expect(snapshot.journeyMastery.find(item => item.domain === 'discovery')).toMatchObject({ title: 'Explorer', actions: 5, nextTitle: 'Builder', percent: 0 });
    expect(snapshot.journeyMastery).toHaveLength(4);
  });

  it('rotates daily and weekly quests and awards a quest bonus only once', () => {
    const initial = getProgressSnapshot();
    expect(initial.dailyQuests).toHaveLength(3);
    expect(initial.weeklyQuests).toHaveLength(3);
    expect(new Set(initial.dailyQuests.map(quest => quest.id)).size).toBe(3);
    expect(new Set(initial.weeklyQuests.map(quest => quest.id)).size).toBe(3);

    const quest = initial.dailyQuests[0]!;
    const eventType = quest.eventTypes[0]!;
    for (let index = 0; index < quest.target; index++) {
      expect(recordProgressEvent(eventType, 'quest-fixture:' + quest.id + ':' + index)).toBe(true);
    }
    const completed = getProgressSnapshot();
    expect(completed.dailyQuests.find(item => item.id === quest.id)).toMatchObject({
      progress: quest.target,
      percent: 100,
      completedAt: expect.any(String)
    });
    const bonus = getDatabase().sqlite.prepare(
      "SELECT COUNT(*) AS count, COALESCE(SUM(points),0) AS points FROM progress_events WHERE event_type='quest_bonus' AND event_key LIKE ?"
    ).get('quest:daily:%:' + quest.id) as { count: number; points: number };
    expect(bonus).toEqual({ count: 1, points: quest.rewardXp });
    expect(completed.questsCompleted).toBe(1);

    const replay = getProgressSnapshot();
    expect(replay.questsCompleted).toBe(1);
    expect(getDatabase().sqlite.prepare("SELECT COUNT(*) AS count FROM progress_events WHERE event_type='quest_bonus'").get()).toMatchObject({ count: 1 });
  });

  it('tracks configurable period goals and awards a one-time completion bonus', () => {
    const goals = defaultGoals.map(goal => goal.period === 'weekly' && goal.metric === 'saved_jobs'
      ? { ...goal, target: 1 }
      : goal);
    updateProgressConfiguration({
      goals,
      reminders: { enabled: false, frequency: 'weekly', time: '18:00', timezone: 'America/Chicago' }
    });
    expect(recordProgressEvent('job_saved', 'job-saved:posting-goal')).toBe(true);
    expect(recordProgressEvent('job_saved', 'job-saved:posting-goal')).toBe(false);
    const snapshot = getProgressSnapshot();
    const weeklySaves = snapshot.goals.find(goal => goal.period === 'weekly' && goal.metric === 'saved_jobs');
    expect(weeklySaves).toMatchObject({ target: 1, progress: 1, percent: 100 });
    expect(snapshot.totalXp).toBe(58);
    expect(getDatabase().sqlite.prepare("SELECT COUNT(*) AS count FROM progress_goal_completions").get()).toMatchObject({ count: 1 });
  });

  it('unlocks career campaign chapters in sequence and pays each chapter once', () => {
    const initial = getProgressSnapshot().careerCampaign;
    expect(initial.chapters).toHaveLength(5);
    expect(initial.chapters[0]?.locked).toBe(false);
    expect(initial.chapters[1]?.locked).toBe(true);

    recordProgressEvent('job_saved', 'campaign-job-1');
    recordProgressEvent('job_saved', 'campaign-job-2');
    recordProgressEvent('job_saved', 'campaign-job-3');
    const beforeApplication = getProgressSnapshot().careerCampaign;
    expect(beforeApplication.chapters[0]?.completedAt).toBeNull();
    expect(beforeApplication.chapters[1]?.locked).toBe(true);

    recordProgressEvent('application_created', 'campaign-application-1');
    const firstChapter = getProgressSnapshot().careerCampaign;
    expect(firstChapter.chapters[0]?.completedAt).toEqual(expect.any(String));
    expect(firstChapter.chapters[1]?.locked).toBe(false);
    expect(firstChapter.currentChapterId).toBe('prepare');

    recordProgressEvent('resume_tailored', 'campaign-resume-1');
    const completed = getProgressSnapshot().careerCampaign;
    expect(completed.chapters[1]?.completedAt).toEqual(expect.any(String));
    expect(completed.chapters[1]?.progress).toBe(1);
    expect(completed.completedChapters).toBe(2);
    expect(completed.chapters[2]?.locked).toBe(false);
    expect(completed.currentChapterId).toBe('apply');
    expect(getDatabase().sqlite.prepare("SELECT COUNT(*) AS count, SUM(points) AS points FROM progress_events WHERE event_type='chapter_bonus'").get())
      .toMatchObject({ count: 2, points: 250 });

    getProgressSnapshot();
    expect(getDatabase().sqlite.prepare("SELECT COUNT(*) AS count FROM progress_events WHERE event_type='chapter_bonus'").get())
      .toMatchObject({ count: 2 });
  });

  it('unlocks cosmetic titles from achievements and profile frames from XP', () => {
    const initial = getProgressSnapshot();
    expect(initial.cosmetics.equippedTitleId).toBeNull();
    expect(initial.cosmetics.equippedFrameId).toBe('standard');
    expect(() => updateProgressCosmetics({ titleId: null, frameId: 'bronze' }))
      .toThrow(/250 XP/i);
    expect(() => updateProgressCosmetics({ titleId: 'first_offer', frameId: 'standard' }))
      .toThrow(/not been unlocked/i);

    recordProgressEvent('job_saved', 'cosmetic-job-1');
    const earnedTitle = getProgressSnapshot();
    expect(earnedTitle.cosmetics.titles.find(item => item.id === 'first_save')?.unlocked).toBe(true);
    expect(earnedTitle.cosmetics.equippedTitleId).toBeNull();

    recordProgressEvent('offer', 'cosmetic-offer-1');
    const equipped = updateProgressCosmetics({ titleId: 'first_save', frameId: 'bronze' });
    expect(equipped.cosmetics.equippedTitle).toBe('Opportunity Scout');
    expect(equipped.cosmetics.equippedFrameId).toBe('bronze');
    expect(getProgressSnapshot().cosmetics).toMatchObject({
      equippedTitleId: 'first_save',
      equippedFrameId: 'bronze'
    });
    expect(() => updateProgressCosmetics({ titleId: 'not-a-title', frameId: 'standard' }))
      .toThrow(/unlocked collection/i);
    expect(() => updateProgressCosmetics({ titleId: null, frameId: 'legendary' }))
      .toThrow(/7,500 XP/i);
  });

  it('keeps reminders disabled by default and dispatches an opted-in reminder once per period', () => {
    expect(dispatchProgressReminder(Date.parse('2026-11-18T12:00:00.000Z'))).toBe(false);
    updateProgressConfiguration({
      goals: defaultGoals,
      reminders: { enabled: true, frequency: 'daily', time: '00:00', timezone: 'UTC' }
    });
    const timestamp = Date.parse('2026-11-18T12:00:00.000Z');
    expect(dispatchProgressReminder(timestamp)).toBe(true);
    expect(dispatchProgressReminder(timestamp + 60000)).toBe(false);
    expect(getDatabase().sqlite.prepare("SELECT COUNT(*) AS count FROM notifications WHERE dedupe_key LIKE 'goal-reminder:%'").get()).toMatchObject({ count: 1 });
  });

  it('rejects incomplete goals and malformed reminder times', () => {
    expect(() => updateProgressConfiguration({
      goals: defaultGoals.slice(1),
      reminders: { enabled: false, frequency: 'weekly', time: '18:00', timezone: 'UTC' }
    })).toThrow('Provide one goal for every period and activity.');
    expect(() => updateProgressConfiguration({
      goals: defaultGoals,
      reminders: { enabled: false, frequency: 'weekly', time: '99:99', timezone: 'UTC' }
    })).toThrow('Choose a valid reminder time and time zone.');
  });
});
