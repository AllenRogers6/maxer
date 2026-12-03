import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createOwner } from './auth.js';
import { getDatabase } from './db/index.js';
import { addManualJob, createApplication } from './jobs.js';
import { createNetworkingContact } from './networking.js';
import { getCareerWorkspace } from './career-workspace.js';
import { deleteWorkspaceData } from './data-management.js';
import {
  buildComingUpCalendar,
  createComingUpItem,
  dispatchComingUpReminders,
  getComingUpSnapshot,
  scheduleCareerPlanTask,
  updateComingUpItem
} from './coming-up.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-coming-up-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

beforeEach(async () => {
  await deleteWorkspaceData();
  await createOwner('coming-up-test-password');
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function createApplicationWithDates() {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
  const job = addManualJob({
    title: 'IT Support Specialist',
    employerName: 'Northstar ' + suffix,
    locationText: 'Minneapolis, MN',
    url: 'https://jobs.example.test/' + suffix
  });
  const application = createApplication(job.id);
  const followUpAt = new Date(Date.now() + 2 * 86400000).toISOString();
  const interviewAt = new Date(Date.now() + 3 * 86400000).toISOString();
  const responseDeadline = new Date(Date.now() + 5 * 86400000).toISOString();
  getDatabase().sqlite.prepare(
    "UPDATE applications SET status = 'offer', follow_up_at = ?, interview_preparation_json = ?, offer_evaluation_json = ? WHERE id = ?"
  ).run(
    followUpAt,
    JSON.stringify({ rounds: [{ id: 'round-manager', name: 'Manager interview', scheduledAt: interviewAt, format: 'video', locationOrLink: 'Secure video link' }] }),
    JSON.stringify({ responseDeadline, basePayAmount: 50000 }),
    application.id
  );
  return { application, followUpAt, interviewAt, responseDeadline };
}

describe('Coming Up planner', () => {
  it('combines application follow-ups, scheduled interviews, and offer deadlines without copying their records', () => {
    const seeded = createApplicationWithDates();
    const snapshot = getComingUpSnapshot(1);

    expect(snapshot.items).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'application_follow_up',
        applicationId: seeded.application.id,
        startsAt: seeded.followUpAt
      }),
      expect.objectContaining({
        kind: 'interview',
        applicationId: seeded.application.id,
        title: 'Manager interview: IT Support Specialist',
        startsAt: seeded.interviewAt
      }),
      expect.objectContaining({
        kind: 'offer_deadline',
        applicationId: seeded.application.id,
        startsAt: seeded.responseDeadline
      })
    ]));
  });

  it('does not keep an offer deadline active after the user records an accepted or declined decision', () => {
    const seeded = createApplicationWithDates();
    for (const decision of ['accepted', 'declined'] as const) {
      getDatabase().sqlite.prepare('UPDATE applications SET offer_evaluation_json = ? WHERE id = ?')
        .run(JSON.stringify({
          responseDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          decision
        }), seeded.application.id);

      expect(getComingUpSnapshot(1).items.some((item) => item.kind === 'offer_deadline')).toBe(false);
      expect(dispatchComingUpReminders()).toBe(0);
    }
  });

  it('rejects invalid owners, dates, and end times before writing planner data', () => {
    const startsAt = new Date(Date.now() + 3600000).toISOString();
    expect(() => createComingUpItem(0, {
      kind: 'personal_event',
      title: 'Invalid owner',
      scheduledAt: startsAt
    })).toThrow(/Authentication required/);
    expect(() => createComingUpItem(1, {
      kind: 'personal_event',
      title: 'Invalid date',
      scheduledAt: 'not-a-date'
    })).toThrow(/valid start date and time/);
    expect(() => createComingUpItem(1, {
      kind: 'personal_event',
      title: 'End before start',
      scheduledAt: startsAt,
      endsAt: new Date(Date.now() + 1800000).toISOString()
    })).toThrow(/end time cannot be before the start time/);
    expect(getComingUpSnapshot(1).items.filter((item) => item.editable)).toHaveLength(0);
  });

  it('creates workspace-owned events and exposes them in the planner snapshot', () => {
    const scheduledAt = new Date(Date.now() + 3600000).toISOString();
    const item = createComingUpItem(1, {
      kind: 'personal_event',
      title: 'Meet workforce counselor',
      description: 'Bring questions about apprenticeship options.',
      scheduledAt
    });

    expect(item).toMatchObject({
      kind: 'personal_event',
      title: 'Meet workforce counselor',
      startsAt: scheduledAt,
      editable: true
    });
    expect(getComingUpSnapshot(1).items).toContainEqual(expect.objectContaining({
      id: item.id,
      title: 'Meet workforce counselor'
    }));
  });

  it('notifies once before upcoming interviews and offer response deadlines', () => {
    const seeded = createApplicationWithDates();
    const interviewAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    const responseDeadline = new Date(Date.now() + 36 * 60 * 60 * 1000).toISOString();
    getDatabase().sqlite.prepare(
      'UPDATE applications SET interview_preparation_json = ?, offer_evaluation_json = ? WHERE id = ?'
    ).run(
      JSON.stringify({ rounds: [{ id: 'round-soon', name: 'Technical interview', scheduledAt: interviewAt, format: 'video' }] }),
      JSON.stringify({ responseDeadline }),
      seeded.application.id
    );

    expect(dispatchComingUpReminders()).toBe(2);
    expect(dispatchComingUpReminders()).toBe(0);
    const titles = getDatabase().sqlite.prepare(
      'SELECT title FROM notifications ORDER BY title'
    ).all() as Array<{ title: string }>;
    expect(titles.map((item) => item.title)).toEqual(expect.arrayContaining([
      'Interview coming up',
      'Offer response deadline approaching'
    ]));
  });

  it('sends scheduled interview reminders while an application is still at the assessment stage', () => {
    const seeded = createApplicationWithDates();
    const scheduledAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    getDatabase().sqlite.prepare(
      "UPDATE applications SET status = 'assessment', interview_preparation_json = ? WHERE id = ?"
    ).run(JSON.stringify({
      rounds: [{ id: 'assessment-interview', name: 'Technical screen', scheduledAt, format: 'video' }]
    }), seeded.application.id);

    expect(dispatchComingUpReminders()).toBe(1);
    expect(dispatchComingUpReminders()).toBe(0);
    expect(getDatabase().sqlite.prepare(
      "SELECT COUNT(*) AS count FROM notifications WHERE title = 'Interview coming up'"
    ).get()).toEqual({ count: 1 });
  });

  it('dispatches a due planner reminder only once for the scheduled date', () => {
    const scheduledAt = new Date(Date.now() - 60000).toISOString();
    const item = createComingUpItem(1, {
      kind: 'learning_task',
      title: 'Review networking notes',
      scheduledAt
    });

    expect(dispatchComingUpReminders()).toBe(1);
    expect(dispatchComingUpReminders()).toBe(0);
    const row = getDatabase().sqlite.prepare(
      'SELECT reminded_at AS remindedAt FROM coming_up_items WHERE id = ?'
    ).get(item.id) as { remindedAt: string | null };
    expect(row.remindedAt).toBeTruthy();

    const rescheduledAt = new Date(Date.now() + 3600000).toISOString();
    updateComingUpItem(1, item.id, { scheduledAt: rescheduledAt });
    const reset = getDatabase().sqlite.prepare(
      'SELECT reminded_at AS remindedAt FROM coming_up_items WHERE id = ?'
    ).get(item.id) as { remindedAt: string | null };
    expect(reset.remindedAt).toBeNull();
    expect(dispatchComingUpReminders()).toBe(0);

    updateComingUpItem(1, item.id, { scheduledAt: new Date(Date.now() - 60000).toISOString() });
    expect(dispatchComingUpReminders()).toBe(1);
    const notification = getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM notifications WHERE title = ?'
    ).get('Coming Up reminder') as { count: number };
    expect(notification.count).toBe(2);
  });

  it('keeps scheduled career-plan tasks linked to the source plan when completed or reopened', () => {
    const client = getDatabase().sqlite;
    const occupationCode = '15-1252.00';
    client.prepare('INSERT INTO onet_occupations (code, title, description) VALUES (?, ?, ?)')
      .run(occupationCode, 'Software Developers', 'Develop and maintain software.');
    client.prepare('INSERT INTO onet_occupation_tasks (occupation_code, task_id, task_text, task_type) VALUES (?, ?, ?, ?)')
      .run(occupationCode, 'task-1', 'Write and test software.', 'Core');
    client.prepare('INSERT INTO career_workspaces (owner_id, occupation_code, completed_task_ids_json, task_ratings_json, notes, saved_at, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?)')
      .run(occupationCode, '[]', '{}', 'Keep the plan practical.', new Date().toISOString(), new Date().toISOString());

    const item = scheduleCareerPlanTask(1, {
      occupationCode,
      taskId: 'foundation',
      scheduledAt: new Date(Date.now() + 86400000).toISOString()
    });
    expect(getComingUpSnapshot(1).unscheduledCareerTasks.some((task) =>
      task.occupationCode === occupationCode && task.taskId === 'foundation'
    )).toBe(false);

    expect(updateComingUpItem(1, item.id, { completed: true }).completed).toBe(true);
    expect(getCareerWorkspace(1, occupationCode)?.completedTaskIds).toContain('foundation');

    expect(updateComingUpItem(1, item.id, { completed: false }).completed).toBe(false);
    expect(getCareerWorkspace(1, occupationCode)?.completedTaskIds).not.toContain('foundation');
  });

  it('includes networking follow-ups in the planner and calendar without private contact details', () => {
    const privateEmail = 'morgan.private@example.com';
    const privatePhone = '612-555-0199';
    const privateNotes = 'Discussed a confidential job search plan.';
    const followUpAt = new Date(Date.now() + 4 * 86400000).toISOString();
    const contact = createNetworkingContact(1, {
      fullName: 'Morgan Rivera',
      company: 'Northstar Analytics',
      role: 'Mentor',
      relationshipType: 'mentor',
      email: privateEmail,
      phone: privatePhone,
      notes: privateNotes,
      nextFollowUpAt: followUpAt
    });
    const snapshot = getComingUpSnapshot(1);
    const item = snapshot.items.find((entry) => entry.id === 'networking-follow-up-' + contact.id);
    expect(item).toMatchObject({
      kind: 'networking_follow_up',
      title: 'Follow up with Morgan Rivera',
      description: 'Professional networking follow-up with Northstar Analytics.',
      startsAt: followUpAt,
      href: '/networking',
      source: 'Networking',
      editable: false
    });

    const calendar = buildComingUpCalendar(snapshot);
    expect(calendar).toContain('SUMMARY:Follow up with Morgan Rivera');
    expect(calendar).toContain('Professional networking follow-up with Northstar Analytics.');
    expect(calendar).not.toContain(privateEmail);
    expect(calendar).not.toContain(privatePhone);
    expect(calendar).not.toContain(privateNotes);
  });

  it('exports active planner items as escaped iCalendar events', () => {
    const active = createComingUpItem(1, {
      kind: 'personal_event',
      title: 'Review, benefits; and terms',
      description: 'Bring line one\nBring line two\u0000',
      scheduledAt: new Date(Date.now() + 3600000).toISOString()
    });
    const completed = createComingUpItem(1, {
      kind: 'personal_event',
      title: 'Already completed event',
      scheduledAt: new Date(Date.now() + 7200000).toISOString()
    });
    updateComingUpItem(1, completed.id, { completed: true });
    const calendar = buildComingUpCalendar(getComingUpSnapshot(1), new Date('2026-11-29T12:00:00.000Z'));

    expect(active.id).toBeTruthy();
    expect(calendar).toContain('BEGIN:VCALENDAR');
    expect(calendar).not.toContain('Already completed event');
    expect(calendar).toContain('SUMMARY:Review\\, benefits\\; and terms');
    expect(calendar).toContain('DESCRIPTION:Bring line one\\nBring line two');
    expect(calendar).toContain('END:VCALENDAR');
    expect(calendar).not.toContain('\u0000');
    expect(calendar.endsWith('\r\n')).toBe(true);
  });
});
