import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  AchievementLibraryError,
  createAchievementRecord,
  deleteAchievementRecord,
  listAchievementRecords,
  normalizeAchievementInput,
  updateAchievementRecord
} from './achievement-library.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-achievement-library-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const client = getDatabase().sqlite;
  client.prepare('INSERT INTO owners (id,password_hash,created_at) VALUES (1,?,?)')
    .run('test-owner', new Date().toISOString());
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function validInput(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Reduced order-processing delays',
    category: 'work',
    context: 'During a busy seasonal period at a small retail operation.',
    action: 'Reviewed the handoff process, documented recurring errors, and reorganized the daily checklist.',
    result: 'The team had a clearer process and fewer avoidable handoff mistakes.',
    impact: 'Average processing time fell by 18%.',
    skills: ['Process improvement', 'Communication'],
    evidenceNotes: 'Compared the documented before-and-after weekly reports.',
    evidenceUrl: 'https://example.test/project-summary',
    status: 'reviewed',
    ...overrides
  };
}

describe('achievement library', () => {
  it('creates, lists, updates, and deletes owner-scoped achievement records', () => {
    const created = createAchievementRecord(1, validInput());
    expect(created).toMatchObject({
      title: 'Reduced order-processing delays',
      category: 'work',
      status: 'reviewed',
      skills: ['Process improvement', 'Communication']
    });
    expect(listAchievementRecords(1).some((item) => item.id === created.id)).toBe(true);
    expect(listAchievementRecords(2)).toEqual([]);

    const updated = updateAchievementRecord(1, created.id, validInput({
      title: 'Improved order handoffs',
      status: 'draft'
    }));
    expect(updated?.title).toBe('Improved order handoffs');
    expect(updated?.status).toBe('draft');
    expect(updateAchievementRecord(2, created.id, validInput())).toBeNull();

    expect(deleteAchievementRecord(2, created.id)).toBe(false);
    expect(deleteAchievementRecord(1, created.id)).toBe(true);
    expect(listAchievementRecords(1).some((item) => item.id === created.id)).toBe(false);
  });

  it('normalizes duplicate skills and rejects unsafe evidence links', () => {
    const normalized = normalizeAchievementInput(validInput({
      skills: ['Planning', 'planning', 'Documentation'],
      evidenceUrl: null
    }));
    expect(normalized.skills).toEqual(['Planning', 'Documentation']);
    expect(normalized.evidenceUrl).toBeNull();
    expect(() => normalizeAchievementInput(validInput({ evidenceUrl: 'javascript:alert(1)' })))
      .toThrow(AchievementLibraryError);
    expect(() => normalizeAchievementInput(validInput({ evidenceUrl: 'https://user:pass@example.test/' })))
      .toThrow(/embedded credentials/i);
  });

  it('enforces bounded fields, required evidence, and valid categories', () => {
    expect(() => normalizeAchievementInput(validInput({ title: '   ' }))).toThrow(/title/i);
    expect(() => normalizeAchievementInput(validInput({ action: 'x'.repeat(1601) }))).toThrow(/1600/i);
    expect(() => normalizeAchievementInput(validInput({ category: 'unknown' }))).toThrow(/category/i);
    expect(updateAchievementRecord(1, randomUUID(), validInput())).toBeNull();
  });
});
