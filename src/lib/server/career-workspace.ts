import {
  CAREER_PLAN_TASK_IDS,
  CAREER_TASK_RATINGS,
  type CareerPlanTaskId,
  type CareerTaskRatings,
  type CareerWorkspaceSummary
} from '#lib/career-workspace.js';
import { getCareerDetail } from './career-discovery.js';
import { getDatabase } from './db/index.js';
import { recordProgressEvent } from './gamification.js';

const MAX_SAVED_CAREERS = 12;
const MAX_RATED_TASKS = 8;
const validTaskIds = new Set<string>(CAREER_PLAN_TASK_IDS);
const validTaskRatings = new Set<string>(CAREER_TASK_RATINGS);

interface CareerWorkspaceRow {
  occupationCode: string;
  completedTaskIdsJson: string;
  taskRatingsJson: string;
  notes: string;
  savedAt: string;
  updatedAt: string;
}

function validateOwner(ownerId: number): void {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) throw new Error('Authentication required.');
}

function validateOccupationCode(occupationCode: string): void {
  if (typeof occupationCode !== 'string' || !/^\d{2}-\d{4}\.\d{2}$/.test(occupationCode)) {
    throw new Error('Select a valid occupation profile.');
  }
}

function parseTaskIds(value: string): CareerPlanTaskId[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((item): item is CareerPlanTaskId =>
      typeof item === 'string' && validTaskIds.has(item)
    ))];
  } catch {
    return [];
  }
}

function parseTaskRatings(value: string, validTasks: Set<string>): CareerTaskRatings {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([task, rating]) =>
      validTasks.has(task) && typeof rating === 'string' && validTaskRatings.has(rating)
    )) as CareerTaskRatings;
  } catch {
    return {};
  }
}

function validateTaskRatings(occupationCode: string, taskRatings: CareerTaskRatings): CareerTaskRatings {
  if (!taskRatings || typeof taskRatings !== 'object' || Array.isArray(taskRatings)) {
    throw new Error('Provide valid reactions to occupation tasks.');
  }
  const career = getCareerDetail(occupationCode);
  if (!career) throw new Error('Career not found.');
  const validTasks = new Set(career.tasks.map((task) => task.text));
  const entries = Object.entries(taskRatings);
  if (entries.length > Math.min(MAX_RATED_TASKS, validTasks.size) || entries.some(([task, rating]) =>
    task.length < 1 || task.length > 1000 || !validTasks.has(task) ||
    typeof rating !== 'string' || !validTaskRatings.has(rating)
  )) {
    throw new Error('Task reactions must match the sample responsibilities shown for this career.');
  }
  return Object.fromEntries(entries) as CareerTaskRatings;
}

function toSummary(row: CareerWorkspaceRow): CareerWorkspaceSummary | null {
  const career = getCareerDetail(row.occupationCode);
  if (!career) return null;
  return {
    occupationCode: row.occupationCode,
    completedTaskIds: parseTaskIds(row.completedTaskIdsJson),
    taskRatings: parseTaskRatings(row.taskRatingsJson, new Set(career.tasks.map((task) => task.text))),
    notes: row.notes,
    savedAt: row.savedAt,
    updatedAt: row.updatedAt,
    career
  };
}

export function getCareerWorkspace(ownerId: number, occupationCode: string): CareerWorkspaceSummary | null {
  validateOwner(ownerId);
  validateOccupationCode(occupationCode);
  const row = getDatabase().sqlite.prepare(
    'SELECT occupation_code AS occupationCode,completed_task_ids_json AS completedTaskIdsJson,task_ratings_json AS taskRatingsJson,notes,saved_at AS savedAt,updated_at AS updatedAt FROM career_workspaces WHERE owner_id=? AND occupation_code=?'
  ).get(ownerId, occupationCode) as CareerWorkspaceRow | undefined;
  return row ? toSummary(row) : null;
}

export function listCareerWorkspaces(ownerId: number): CareerWorkspaceSummary[] {
  validateOwner(ownerId);
  const rows = getDatabase().sqlite.prepare(
    'SELECT occupation_code AS occupationCode,completed_task_ids_json AS completedTaskIdsJson,task_ratings_json AS taskRatingsJson,notes,saved_at AS savedAt,updated_at AS updatedAt FROM career_workspaces WHERE owner_id=? ORDER BY saved_at DESC,occupation_code LIMIT ?'
  ).all(ownerId, MAX_SAVED_CAREERS) as CareerWorkspaceRow[];
  return rows.flatMap((row) => {
    const summary = toSummary(row);
    return summary ? [summary] : [];
  });
}

export function saveCareerToWorkspace(
  ownerId: number,
  occupationCode: string,
  taskRatings?: CareerTaskRatings
): CareerWorkspaceSummary {
  validateOwner(ownerId);
  validateOccupationCode(occupationCode);
  if (!getCareerDetail(occupationCode)) throw new Error('Career not found.');
  const validatedRatings = taskRatings === undefined ? undefined : validateTaskRatings(occupationCode, taskRatings);
  const client = getDatabase().sqlite;
  let created = false;
  client.transaction(() => {
    const existing = client.prepare('SELECT 1 FROM career_workspaces WHERE owner_id=? AND occupation_code=?').get(ownerId, occupationCode);
    if (existing) {
      if (validatedRatings !== undefined) {
        client.prepare('UPDATE career_workspaces SET task_ratings_json=?,updated_at=? WHERE owner_id=? AND occupation_code=?')
          .run(JSON.stringify(validatedRatings), new Date().toISOString(), ownerId, occupationCode);
      }
      return;
    }
    const count = (client.prepare('SELECT COUNT(*) AS count FROM career_workspaces WHERE owner_id=?').get(ownerId) as { count: number }).count;
    if (count >= MAX_SAVED_CAREERS) throw new Error('You can save up to 12 careers for comparison. Remove one before adding another.');
    const now = new Date().toISOString();
    client.prepare('INSERT INTO career_workspaces(owner_id,occupation_code,completed_task_ids_json,task_ratings_json,notes,saved_at,updated_at) VALUES(?,?,\'[]\',?,\'\',?,?)')
      .run(ownerId, occupationCode, JSON.stringify(validatedRatings ?? {}), now, now);
    created = true;
  }).immediate();
  if (created) recordProgressEvent('career_saved', 'career-saved:' + ownerId + ':' + occupationCode);
  const saved = getCareerWorkspace(ownerId, occupationCode);
  if (!saved) throw new Error('The career could not be saved.');
  return saved;
}

export function updateCareerWorkspace(
  ownerId: number,
  occupationCode: string,
  completedTaskIds: CareerPlanTaskId[],
  notes: string,
  taskRatings?: CareerTaskRatings
): CareerWorkspaceSummary {
  validateOwner(ownerId);
  validateOccupationCode(occupationCode);
  if (!Array.isArray(completedTaskIds) || completedTaskIds.length > CAREER_PLAN_TASK_IDS.length ||
    completedTaskIds.some((item) => typeof item !== 'string' || !validTaskIds.has(item)) ||
    new Set(completedTaskIds).size !== completedTaskIds.length) {
    throw new Error('The career plan contains an invalid task selection.');
  }
  if (typeof notes !== 'string' || notes.length > 2000) throw new Error('Career plan notes cannot exceed 2,000 characters.');
  const existing = saveCareerToWorkspace(ownerId, occupationCode);
  const previousTasks = new Set(existing.completedTaskIds);
  const validatedRatings = taskRatings === undefined ? existing.taskRatings : validateTaskRatings(occupationCode, taskRatings);
  const now = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'UPDATE career_workspaces SET completed_task_ids_json=?,task_ratings_json=?,notes=?,updated_at=? WHERE owner_id=? AND occupation_code=?'
  ).run(JSON.stringify(completedTaskIds), JSON.stringify(validatedRatings), notes, now, ownerId, occupationCode);
  const updated = getCareerWorkspace(ownerId, occupationCode);
  if (!updated) throw new Error('The career plan could not be saved.');
  for (const taskId of completedTaskIds) {
    if (!previousTasks.has(taskId)) {
      recordProgressEvent('career_plan_step_completed', 'career-plan-step:' + ownerId + ':' + occupationCode + ':' + taskId);
    }
  }
  return updated;
}

export function deleteCareerFromWorkspace(ownerId: number, occupationCode: string): boolean {
  validateOwner(ownerId);
  validateOccupationCode(occupationCode);
  return getDatabase().sqlite.prepare(
    'DELETE FROM career_workspaces WHERE owner_id=? AND occupation_code=?'
  ).run(ownerId, occupationCode).changes === 1;
}
