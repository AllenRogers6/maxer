import { randomUUID } from 'node:crypto';
import {
  CAREER_PLAN_TASK_IDS,
  buildCareerActionPlan,
  type CareerPlanCareer,
  type CareerPlanTaskId
} from '#lib/career-workspace.js';
import { getCareerDetail } from './career-discovery.js';
import {
  getCareerWorkspace,
  listCareerWorkspaces,
  updateCareerWorkspace
} from './career-workspace.js';
import { getDatabase } from './db/index.js';
import { getProgressSnapshot } from './gamification.js';
import { parseInterviewPreparation } from './interview-preparation.js';
import { createUserNotification } from './notifications.js';
import { parseOfferEvaluation } from './offer-evaluation.js';

type ComingUpItemKind =
  | 'application_follow_up'
  | 'networking_follow_up'
  | 'interview'
  | 'offer_deadline'
  | 'progress_goal'
  | 'learning_task'
  | 'personal_event';

export interface ComingUpItem {
  id: string;
  kind: ComingUpItemKind;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string | null;
  href: string | null;
  completed: boolean;
  editable: boolean;
  source: string;
  applicationId: string | null;
  occupationCode: string | null;
  careerTaskId: CareerPlanTaskId | null;
}

interface UnscheduledCareerTask {
  key: string;
  occupationCode: string;
  careerTitle: string;
  taskId: CareerPlanTaskId;
  title: string;
  description: string;
}

export interface ComingUpSnapshot {
  items: ComingUpItem[];
  unscheduledCareerTasks: UnscheduledCareerTask[];
  reminders: {
    enabled: boolean;
    frequency: 'daily' | 'weekly' | 'monthly';
    time: string;
    timezone: string;
  };
  summary: {
    overdue: number;
    today: number;
    nextSevenDays: number;
    unscheduledTasks: number;
  };
}

export interface CreateComingUpItemInput {
  kind: 'learning_task' | 'personal_event';
  title: string;
  description?: string;
  scheduledAt: string;
  endsAt?: string | null;
}

export interface ScheduleCareerTaskInput {
  occupationCode: string;
  taskId: CareerPlanTaskId;
  scheduledAt: string;
  endsAt?: string | null;
}

export interface UpdateComingUpItemInput {
  scheduledAt?: string;
  endsAt?: string | null;
  completed?: boolean;
}

interface ComingUpRow {
  id: string;
  kind: 'learning_task' | 'personal_event';
  title: string;
  description: string;
  scheduledAt: string;
  endsAt: string | null;
  occupationCode: string | null;
  careerTaskId: CareerPlanTaskId | null;
  completedAt: string | null;
}

export class ComingUpError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'ComingUpError';
  }
}

function validateOwner(ownerId: number): void {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) throw new ComingUpError('Authentication required.', 401);
}

function normalizeDateTime(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim() || !Number.isFinite(Date.parse(value))) {
    throw new ComingUpError('Choose a valid ' + label + ' date and time.');
  }
  return new Date(value).toISOString();
}

function normalizeOptionalEnd(value: unknown, start: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  const end = normalizeDateTime(value, 'end');
  if (Date.parse(end) < Date.parse(start)) throw new ComingUpError('The end time cannot be before the start time.');
  return end;
}

function stripControlCharacters(value: string): string {
  return Array.from(value).filter((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code === 0x09 || code === 0x0a ||
      (code > 0x1f && (code < 0x7f || code > 0x9f));
  }).join('');
}

function safeText(value: unknown, limit: number, label: string, required = false): string {
  if (typeof value !== 'string') throw new ComingUpError('Provide a valid ' + label + '.');
  const normalized = stripControlCharacters(value.replace(/\r\n?/g, '\n')).trim();
  if (required && !normalized) throw new ComingUpError('Provide a ' + label + '.');
  if (normalized.length > limit) throw new ComingUpError(label + ' cannot exceed ' + limit + ' characters.');
  return normalized;
}

function dateKeyInTimeZone(timestamp: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + '-' + values.month + '-' + values.day;
}

function parseCalendarDateKey(dateKey: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  const year = Number(match?.[1]);
  const month = Number(match?.[2]);
  const day = Number(match?.[3]);
  const validation = new Date(0);
  validation.setUTCFullYear(year, month - 1, day);
  if (!match || !Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day) ||
      month < 1 || month > 12 || day < 1 ||
      validation.getUTCFullYear() !== year || validation.getUTCMonth() + 1 !== month || validation.getUTCDate() !== day) {
    throw new ComingUpError('Provide a valid calendar date.');
  }
  return { year, month, day };
}

function zonedMidnightUtc(dateKey: string, timezone: string): number {
  const { year, month, day } = parseCalendarDateKey(dateKey);
  let guess = Date.UTC(year, month - 1, day);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  for (let attempt = 0; attempt < 4; attempt++) {
    const values = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((part) => [part.type, part.value]));
    const displayed = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day),
      Number(values.hour), Number(values.minute), Number(values.second));
    const difference = Date.UTC(year, month - 1, day) - displayed;
    if (difference === 0) break;
    guess += difference;
  }
  return guess;
}

function addCalendarDays(dateKey: string, days: number): string {
  const { year, month, day } = parseCalendarDateKey(dateKey);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function itemFromRow(row: ComingUpRow): ComingUpItem {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    description: row.description,
    startsAt: row.scheduledAt,
    endsAt: row.endsAt,
    href: row.occupationCode ? '/career-finder' : null,
    completed: row.completedAt !== null,
    editable: true,
    source: row.occupationCode ? 'Career plan' : row.kind === 'personal_event' ? 'Personal calendar' : 'Learning task',
    applicationId: null,
    occupationCode: row.occupationCode,
    careerTaskId: row.careerTaskId
  };
}

export function createComingUpItem(ownerId: number, input: CreateComingUpItemInput): ComingUpItem {
  validateOwner(ownerId);
  if (input.kind !== 'learning_task' && input.kind !== 'personal_event') {
    throw new ComingUpError('Choose a supported event type.');
  }
  const title = safeText(input.title, 160, 'title', true);
  const description = safeText(input.description ?? '', 1200, 'description');
  const scheduledAt = normalizeDateTime(input.scheduledAt, 'start');
  const endsAt = normalizeOptionalEnd(input.endsAt, scheduledAt);
  const client = getDatabase().sqlite;
  const count = (client.prepare(
    "SELECT COUNT(*) AS count FROM coming_up_items WHERE owner_id = ? AND occupation_code IS NULL"
  ).get(ownerId) as { count: number }).count;
  if (count >= 500) throw new ComingUpError('You can keep up to 500 personal planner items. Remove an older item before adding another.', 409);
  const id = randomUUID();
  const now = new Date().toISOString();
  client.prepare(
    'INSERT INTO coming_up_items (id, owner_id, kind, title, description, scheduled_at, ends_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, ownerId, input.kind, title, description, scheduledAt, endsAt, now, now);
  return {
    id,
    kind: input.kind,
    title,
    description,
    startsAt: scheduledAt,
    endsAt,
    href: null,
    completed: false,
    editable: true,
    source: input.kind === 'personal_event' ? 'Personal calendar' : 'Learning task',
    applicationId: null,
    occupationCode: null,
    careerTaskId: null
  };
}

export function scheduleCareerPlanTask(ownerId: number, input: ScheduleCareerTaskInput): ComingUpItem {
  validateOwner(ownerId);
  if (!/^\d{2}-\d{4}\.\d{2}$/.test(input.occupationCode) ||
    !CAREER_PLAN_TASK_IDS.includes(input.taskId)) {
    throw new ComingUpError('Select a valid saved career plan task.');
  }
  const workspace = getCareerWorkspace(ownerId, input.occupationCode);
  if (!workspace) throw new ComingUpError('Saved career plan not found.', 404);
  if (workspace.completedTaskIds.includes(input.taskId)) {
    throw new ComingUpError('This career plan task is already complete.');
  }
  const career = getCareerDetail(input.occupationCode);
  if (!career) throw new ComingUpError('Career details are unavailable. Refresh the career data and try again.', 404);
  const task = buildCareerActionPlan(career as CareerPlanCareer).find((item) => item.id === input.taskId);
  if (!task) throw new ComingUpError('Career plan task was not found.', 404);

  const scheduledAt = normalizeDateTime(input.scheduledAt, 'start');
  const endsAt = normalizeOptionalEnd(input.endsAt, scheduledAt);
  const id = randomUUID();
  const now = new Date().toISOString();
  try {
    getDatabase().sqlite.prepare(
      'INSERT INTO coming_up_items (id, owner_id, kind, title, description, scheduled_at, ends_at, occupation_code, career_task_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, ownerId, 'learning_task', task.title, task.description, scheduledAt, endsAt, input.occupationCode, input.taskId, now, now);
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw new ComingUpError('This career plan task is already scheduled.');
    }
    throw error;
  }
  return {
    id,
    kind: 'learning_task',
    title: task.title,
    description: task.description,
    startsAt: scheduledAt,
    endsAt,
    href: '/career-finder',
    completed: false,
    editable: true,
    source: 'Career plan · ' + career.title,
    applicationId: null,
    occupationCode: input.occupationCode,
    careerTaskId: input.taskId
  };
}

export function updateComingUpItem(ownerId: number, id: string, input: UpdateComingUpItemInput): ComingUpItem {
  validateOwner(ownerId);
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw new ComingUpError('Planner item not found.', 404);
  if (input.scheduledAt === undefined && input.endsAt === undefined && input.completed === undefined) {
    throw new ComingUpError('Provide an item update.');
  }
  if (input.completed !== undefined && typeof input.completed !== 'boolean') {
    throw new ComingUpError('Choose whether the item is complete.');
  }
  const client = getDatabase().sqlite;
  const row = client.prepare(
    'SELECT id, kind, title, description, scheduled_at AS scheduledAt, ends_at AS endsAt, occupation_code AS occupationCode, career_task_id AS careerTaskId, completed_at AS completedAt FROM coming_up_items WHERE id = ? AND owner_id = ?'
  ).get(id, ownerId) as ComingUpRow | undefined;
  if (!row) throw new ComingUpError('Planner item not found.', 404);

  const scheduledAt = input.scheduledAt === undefined
    ? row.scheduledAt
    : normalizeDateTime(input.scheduledAt, 'start');
  const endsAt = input.endsAt === undefined
    ? row.endsAt
    : normalizeOptionalEnd(input.endsAt, scheduledAt);
  if (endsAt && Date.parse(endsAt) < Date.parse(scheduledAt)) {
    throw new ComingUpError('The end time cannot be before the start time.');
  }
  const completedAt = input.completed === undefined
    ? row.completedAt
    : input.completed ? (row.completedAt ?? new Date().toISOString()) : null;
  const timestamp = new Date().toISOString();

  client.transaction(() => {
    if (input.completed !== undefined && row.occupationCode && row.careerTaskId && completedAt !== row.completedAt) {
      const workspace = getCareerWorkspace(ownerId, row.occupationCode);
      if (!workspace) throw new ComingUpError('The linked career plan no longer exists.', 404);
      const completed = new Set(workspace.completedTaskIds);
      if (input.completed) completed.add(row.careerTaskId);
      else completed.delete(row.careerTaskId);
      updateCareerWorkspace(ownerId, row.occupationCode, [...completed], workspace.notes, workspace.taskRatings);
    }
    client.prepare(
      'UPDATE coming_up_items SET scheduled_at = ?, ends_at = ?, completed_at = ?, reminded_at = CASE WHEN scheduled_at <> ? THEN NULL ELSE reminded_at END, updated_at = ? WHERE id = ? AND owner_id = ?'
    ).run(scheduledAt, endsAt, completedAt, scheduledAt, timestamp, id, ownerId);
  }).immediate();

  const updated = client.prepare(
    'SELECT id, kind, title, description, scheduled_at AS scheduledAt, ends_at AS endsAt, occupation_code AS occupationCode, career_task_id AS careerTaskId, completed_at AS completedAt FROM coming_up_items WHERE id = ? AND owner_id = ?'
  ).get(id, ownerId) as ComingUpRow | undefined;
  if (!updated) throw new ComingUpError('Planner item not found.', 404);
  return itemFromRow(updated);
}

export function deleteComingUpItem(ownerId: number, id: string): boolean {
  validateOwner(ownerId);
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) return false;
  return getDatabase().sqlite.prepare(
    'DELETE FROM coming_up_items WHERE id = ? AND owner_id = ?'
  ).run(id, ownerId).changes === 1;
}

export function getComingUpSnapshot(ownerId: number, nowMs = Date.now()): ComingUpSnapshot {
  validateOwner(ownerId);
  const client = getDatabase().sqlite;
  const cutoff = new Date(nowMs - 14 * 86400000).toISOString();
  const items: ComingUpItem[] = [];

  const applications = client.prepare(
    `SELECT a.id, a.status, a.follow_up_at AS followUpAt, a.interview_preparation_json AS interviewPreparationJson,
      a.offer_evaluation_json AS offerEvaluationJson, j.title, j.employer_name AS employerName
     FROM applications a JOIN job_postings j ON j.id = a.job_posting_id
     WHERE a.status IN ('applied','assessment','interview_requested','interview_scheduled','offer')
     ORDER BY a.updated_at DESC LIMIT 500`
  ).all() as Array<{
    id: string; status: string; followUpAt: string | null; interviewPreparationJson: string | null;
    offerEvaluationJson: string | null; title: string; employerName: string;
  }>;

  for (const application of applications) {
    if (application.followUpAt && Number.isFinite(Date.parse(application.followUpAt))) {
      items.push({
        id: 'application-follow-up-' + application.id,
        kind: 'application_follow_up',
        title: 'Follow up: ' + application.title,
        description: 'Follow up with ' + application.employerName + ' about this application.',
        startsAt: new Date(application.followUpAt).toISOString(),
        endsAt: null,
        href: '/applications#application-' + encodeURIComponent(application.id),
        completed: false,
        editable: false,
        source: application.employerName,
        applicationId: application.id,
        occupationCode: null,
        careerTaskId: null
      });
    }

    const preparation = parseInterviewPreparation(application.interviewPreparationJson);
    for (const round of preparation.rounds) {
      if (!round.scheduledAt || !Number.isFinite(Date.parse(round.scheduledAt)) || Date.parse(round.scheduledAt) < Date.parse(cutoff)) continue;
      items.push({
        id: 'interview-' + application.id + '-' + round.id,
        kind: 'interview',
        title: round.name + ': ' + application.title,
        description: [application.employerName, round.format === 'unspecified' ? '' : round.format, round.locationOrLink, round.interviewers, round.notes]
          .filter(Boolean).join(' · '),
        startsAt: round.scheduledAt,
        endsAt: null,
        href: '/interview-prep/' + encodeURIComponent(application.id),
        completed: false,
        editable: false,
        source: application.employerName,
        applicationId: application.id,
        occupationCode: null,
        careerTaskId: null
      });
    }

    if (application.status === 'offer') {
      const offer = parseOfferEvaluation(application.offerEvaluationJson);
      if (offer.decision !== 'accepted' && offer.decision !== 'declined' &&
        offer.responseDeadline && Number.isFinite(Date.parse(offer.responseDeadline)) &&
        Date.parse(offer.responseDeadline) >= Date.parse(cutoff)) {
        items.push({
          id: 'offer-deadline-' + application.id,
          kind: 'offer_deadline',
          title: 'Offer response deadline: ' + application.title,
          description: 'Confirm the response deadline with ' + application.employerName + '. This date is a reference from your offer evaluation and does not contact the employer.',
          startsAt: offer.responseDeadline,
          endsAt: null,
          href: '/offer-evaluation/' + encodeURIComponent(application.id),
          completed: false,
          editable: false,
          source: application.employerName,
          applicationId: application.id,
          occupationCode: null,
          careerTaskId: null
        });
      }
    }
  }

  const progress = getProgressSnapshot(nowMs);
  for (const goal of progress.goals) {
    if (goal.target <= 0 || goal.progress >= goal.target || !Number.isFinite(Date.parse(goal.periodEnd))) continue;
    items.push({
      id: 'progress-goal-' + goal.period + '-' + goal.metric,
      kind: 'progress_goal',
      title: 'Goal deadline: ' + goal.label,
      description: goal.progress + ' of ' + goal.target + ' completed for ' + goal.period + '.',
      startsAt: new Date(Math.max(Date.parse(goal.periodStart), Date.parse(goal.periodEnd) - 1)).toISOString(),
      endsAt: null,
      href: '/progress#goals',
      completed: false,
      editable: false,
      source: goal.period.charAt(0).toUpperCase() + goal.period.slice(1) + ' goal',
      applicationId: null,
      occupationCode: null,
      careerTaskId: null
    });
  }

  const networkingFollowUps = client.prepare(`SELECT id, full_name AS fullName, company, next_follow_up_at AS nextFollowUpAt
    FROM networking_contacts
    WHERE owner_id = ? AND status != 'inactive' AND next_follow_up_at IS NOT NULL
    ORDER BY next_follow_up_at ASC LIMIT 500`)
    .all(ownerId) as Array<{ id: string; fullName: string; company: string; nextFollowUpAt: string }>;
  for (const contact of networkingFollowUps) {
    if (!Number.isFinite(Date.parse(contact.nextFollowUpAt))) continue;
    items.push({
      id: 'networking-follow-up-' + contact.id,
      kind: 'networking_follow_up',
      title: 'Follow up with ' + contact.fullName,
      description: contact.company ? 'Professional networking follow-up with ' + contact.company + '.' : 'Professional networking follow-up.',
      startsAt: new Date(contact.nextFollowUpAt).toISOString(),
      endsAt: null,
      href: '/networking',
      completed: false,
      editable: false,
      source: 'Networking',
      applicationId: null,
      occupationCode: null,
      careerTaskId: null
    });
  }

  const rows = client.prepare(
    'SELECT id, kind, title, description, scheduled_at AS scheduledAt, ends_at AS endsAt, occupation_code AS occupationCode, career_task_id AS careerTaskId, completed_at AS completedAt FROM coming_up_items WHERE owner_id = ? ORDER BY scheduled_at ASC'
  ).all(ownerId) as ComingUpRow[];
  for (const row of rows) items.push(itemFromRow(row));

  const scheduledCareerTasks = new Set(
    rows.filter((row) => row.occupationCode && row.careerTaskId)
      .map((row) => row.occupationCode + ':' + row.careerTaskId)
  );
  const unscheduledCareerTasks: UnscheduledCareerTask[] = [];
  for (const workspace of listCareerWorkspaces(ownerId)) {
    const career = getCareerDetail(workspace.occupationCode);
    if (!career) continue;
    const tasks = buildCareerActionPlan(career as CareerPlanCareer);
    for (const task of tasks) {
      const key = workspace.occupationCode + ':' + task.id;
      if (workspace.completedTaskIds.includes(task.id) || scheduledCareerTasks.has(key)) continue;
      unscheduledCareerTasks.push({
        key,
        occupationCode: workspace.occupationCode,
        careerTitle: workspace.career.title,
        taskId: task.id,
        title: task.title,
        description: task.description
      });
    }
  }

  items.sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt) || left.title.localeCompare(right.title));
  const incomplete = items.filter((item) => !item.completed);
  const plannerTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const todayKey = dateKeyInTimeZone(nowMs, plannerTimezone);
  const startOfToday = zonedMidnightUtc(todayKey, plannerTimezone);
  const startOfTomorrow = zonedMidnightUtc(addCalendarDays(todayKey, 1), plannerTimezone);
  const nextSevenDays = zonedMidnightUtc(addCalendarDays(todayKey, 8), plannerTimezone);

  return {
    items,
    unscheduledCareerTasks,
    reminders: progress.reminders,
    summary: {
      overdue: incomplete.filter((item) => Date.parse(item.startsAt) < startOfToday).length,
      today: incomplete.filter((item) => Date.parse(item.startsAt) >= startOfToday && Date.parse(item.startsAt) < startOfTomorrow).length,
      nextSevenDays: incomplete.filter((item) => Date.parse(item.startsAt) >= startOfTomorrow && Date.parse(item.startsAt) < nextSevenDays).length,
      unscheduledTasks: unscheduledCareerTasks.length
    }
  };
}

export function dispatchComingUpReminders(nowMs = Date.now()): number {
  const client = getDatabase().sqlite;
  const now = new Date(nowMs).toISOString();
  return client.transaction(() => {
    const due = client.prepare(
      'SELECT id, title, description, scheduled_at AS scheduledAt FROM coming_up_items WHERE scheduled_at <= ? AND completed_at IS NULL AND reminded_at IS NULL ORDER BY scheduled_at ASC LIMIT 100'
    ).all(now) as Array<{ id: string; title: string; description: string; scheduledAt: string }>;
    for (const item of due) {
      createUserNotification({
        kind: 'action_required',
        title: 'Coming Up reminder',
        body: item.title + (item.description ? ' · ' + item.description : ''),
        href: '/coming-up#item-' + encodeURIComponent(item.id),
        dedupeKey: 'coming-up-item:' + item.id + ':' + item.scheduledAt
      });
      client.prepare('UPDATE coming_up_items SET reminded_at = ?, updated_at = ? WHERE id = ? AND reminded_at IS NULL')
        .run(now, now, item.id);
    }

    const currentTime = Date.parse(now);
    const applications = client.prepare(
      "SELECT a.id, a.status, a.interview_preparation_json AS interviewPreparationJson, a.offer_evaluation_json AS offerEvaluationJson, j.title, j.employer_name AS employerName FROM applications a JOIN job_postings j ON j.id = a.job_posting_id WHERE a.status IN ('applied','assessment','interview_requested','interview_scheduled','offer') LIMIT 500"
    ).all() as Array<{
      id: string; status: string; interviewPreparationJson: string | null; offerEvaluationJson: string | null;
      title: string; employerName: string;
    }>;
    let applicationReminderCount = 0;
    for (const application of applications) {
      const preparation = parseInterviewPreparation(application.interviewPreparationJson);
      for (const round of preparation.rounds) {
        if (!round.scheduledAt) continue;
        const scheduled = Date.parse(round.scheduledAt);
        if (!Number.isFinite(scheduled) || scheduled <= currentTime || scheduled > currentTime + 24 * 60 * 60 * 1000) continue;
        const notificationId = createUserNotification({
          kind: 'action_required',
          title: 'Interview coming up',
          body: round.name + ' for ' + application.title + ' at ' + application.employerName + ' is scheduled within 24 hours.',
          href: '/interview-prep/' + encodeURIComponent(application.id),
          dedupeKey: 'coming-up-interview:' + application.id + ':' + round.id + ':' + round.scheduledAt
        });
        if (notificationId) applicationReminderCount++;
      }
      if (application.status === 'offer') {
        const offer = parseOfferEvaluation(application.offerEvaluationJson);
        const deadline = offer.responseDeadline ? Date.parse(offer.responseDeadline) : Number.NaN;
        if (offer.decision !== 'accepted' && offer.decision !== 'declined' &&
          Number.isFinite(deadline) && deadline > currentTime && deadline <= currentTime + 48 * 60 * 60 * 1000) {
          const notificationId = createUserNotification({
            kind: 'action_required',
            title: 'Offer response deadline approaching',
            body: 'Your response deadline for ' + application.title + ' at ' + application.employerName + ' is within 48 hours.',
            href: '/offer-evaluation/' + encodeURIComponent(application.id),
            dedupeKey: 'coming-up-offer-deadline:' + application.id + ':' + offer.responseDeadline
          });
          if (notificationId) applicationReminderCount++;
        }
      }
    }
    return due.length + applicationReminderCount;
  }).immediate();
}

function escapeIcsText(value: string): string {
  return stripControlCharacters(value)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function icsDateTime(value: string): string {
  return new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function foldIcsLine(value: string): string {
  const lines: string[] = [];
  let current = '';
  for (const character of value) {
    if (Buffer.byteLength(current + character, 'utf8') > 73) {
      lines.push(current);
      current = ' ' + character;
    } else {
      current += character;
    }
  }
  lines.push(current);
  return lines.join('\r\n');
}

export function buildComingUpCalendar(snapshot: ComingUpSnapshot, generatedAt = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Maxer//Coming Up Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH'
  ];
  for (const item of snapshot.items.filter((entry) => !entry.completed)) {
    const start = Date.parse(item.startsAt);
    if (!Number.isFinite(start)) continue;
    const end = item.endsAt && Number.isFinite(Date.parse(item.endsAt))
      ? Date.parse(item.endsAt)
      : start + 30 * 60000;
    const details = [item.description, 'Source: ' + item.source].filter(Boolean).join('\n');
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + escapeIcsText(item.id) + '@maxer.local',
      'DTSTAMP:' + icsDateTime(generatedAt.toISOString()),
      'DTSTART:' + icsDateTime(item.startsAt),
      'DTEND:' + icsDateTime(new Date(Math.max(start, end)).toISOString()),
      'SUMMARY:' + escapeIcsText(item.title),
      'DESCRIPTION:' + escapeIcsText(details),
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}
