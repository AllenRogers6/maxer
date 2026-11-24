import { getDatabase } from './db/index.js';

export interface ApplicationWorkflowPreferences {
  lastResumeChoice: string | null;
  lastTemplate: 'ats' | 'modern' | 'compact' | 'executive';
  queueMaxConcurrency: number;
  queueDailyQuota: number;
  followUpDays: number;
}

const TEMPLATES = ['ats', 'modern', 'compact', 'executive'] as const;

export function getApplicationWorkflowPreferences(): ApplicationWorkflowPreferences {
  const row = getDatabase().sqlite.prepare(
    'SELECT last_application_resume_choice AS lastResumeChoice, last_application_template AS lastTemplate, application_queue_max_concurrency AS queueMaxConcurrency, application_queue_daily_quota AS queueDailyQuota, application_follow_up_days AS followUpDays FROM preferences WHERE id = 1'
  ).get() as {
    lastResumeChoice: string | null; lastTemplate: string | null;
    queueMaxConcurrency: number | null; queueDailyQuota: number | null; followUpDays: number | null;
  } | undefined;
  return {
    lastResumeChoice: row?.lastResumeChoice ?? null,
    lastTemplate: TEMPLATES.includes(row?.lastTemplate as (typeof TEMPLATES)[number]) ? row!.lastTemplate as ApplicationWorkflowPreferences['lastTemplate'] : 'ats',
    queueMaxConcurrency: Math.max(1, Math.min(2, Number(row?.queueMaxConcurrency ?? 1))),
    queueDailyQuota: Math.max(1, Math.min(25, Number(row?.queueDailyQuota ?? 3))),
    followUpDays: Math.max(1, Math.min(30, Number(row?.followUpDays ?? 7)))
  };
}

export function saveApplicationWorkflowPreferences(input: Partial<ApplicationWorkflowPreferences>): ApplicationWorkflowPreferences {
  const current = getApplicationWorkflowPreferences();
  const next = {
    lastResumeChoice: input.lastResumeChoice === undefined ? current.lastResumeChoice : input.lastResumeChoice,
    lastTemplate: input.lastTemplate === undefined ? current.lastTemplate : input.lastTemplate,
    queueMaxConcurrency: input.queueMaxConcurrency === undefined ? current.queueMaxConcurrency : Math.max(1, Math.min(2, Math.trunc(input.queueMaxConcurrency))),
    queueDailyQuota: input.queueDailyQuota === undefined ? current.queueDailyQuota : Math.max(1, Math.min(25, Math.trunc(input.queueDailyQuota))),
    followUpDays: input.followUpDays === undefined ? current.followUpDays : Math.max(1, Math.min(30, Math.trunc(input.followUpDays)))
  };
  if (next.lastTemplate !== null && !TEMPLATES.includes(next.lastTemplate)) throw new Error('Choose a supported resume template.');
  if (next.lastResumeChoice !== null && (typeof next.lastResumeChoice !== 'string' || next.lastResumeChoice.length > 80)) {
    throw new Error('The saved resume choice is invalid.');
  }
  const timestamp = new Date().toISOString();
  const client = getDatabase().sqlite;
  client.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(timestamp, timestamp);
  client.prepare(
    'UPDATE preferences SET last_application_resume_choice = ?, last_application_template = ?, application_queue_max_concurrency = ?, application_queue_daily_quota = ?, application_follow_up_days = ?, updated_at = ? WHERE id = 1'
  ).run(next.lastResumeChoice, next.lastTemplate, next.queueMaxConcurrency, next.queueDailyQuota, next.followUpDays, timestamp);
  return getApplicationWorkflowPreferences();
}

export function rememberApplicationResumeChoice(resumeChoice: string | null): void {
  const valid = resumeChoice === null || /^[0-9a-f-]{36}$/i.test(resumeChoice) || /^(?:original|tailored):[0-9a-f-]{36}$/i.test(resumeChoice);
  if (!valid) return;
  saveApplicationWorkflowPreferences({ lastResumeChoice: resumeChoice && /^[0-9a-f-]{36}$/i.test(resumeChoice) ? 'original:' + resumeChoice : resumeChoice });
}

export function getDefaultApplicationFollowUpAt(from = new Date()): string {
  const days = getApplicationWorkflowPreferences().followUpDays;
  const target = new Date(from);
  target.setDate(target.getDate() + days);
  target.setHours(9, 0, 0, 0);
  return target.toISOString();
}
