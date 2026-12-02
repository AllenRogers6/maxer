import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { prioritizeResumeSkillsForJob, validateSkillListRewrite } from './ai-document-assistance.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalDatabaseKey = process.env.MAXER_DATABASE_KEY;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-ai-onet-test-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
}, 30000);

afterAll(() => {
  if (testDirectory) getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalDatabaseKey === undefined) delete process.env.MAXER_DATABASE_KEY;
  else process.env.MAXER_DATABASE_KEY = originalDatabaseKey;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('O*NET-assisted resume skill ranking', () => {
  it('reorders only existing skills when the job description is unavailable', () => {
    const client = getDatabase().sqlite;
    const occupationCode = '43-4051.00';
    client.prepare('INSERT OR IGNORE INTO onet_occupations(code,title,description) VALUES(?,?,?)')
      .run(occupationCode, 'Customer Service Representatives', 'Assist customers and resolve inquiries.');
    const addSkill = client.prepare(
      'INSERT OR REPLACE INTO onet_occupation_transferable_skills(occupation_code,element_id,skill_name,importance_score,level_score) VALUES(?,?,?,?,?)'
    );
    addSkill.run(occupationCode, '2.B.1.a', 'Service Orientation', 5, 4.5);
    addSkill.run(occupationCode, '2.B.1.b', 'Coordination', 4.4, 4);
    addSkill.run(occupationCode, '2.B.1.c', 'Time Management', 4.2, 4);
    addSkill.run(occupationCode, '2.B.1.d', 'Speaking', 3.8, 3.8);
    addSkill.run(occupationCode, '2.B.1.e', 'Organizing Work', 3.1, 3);

    const original = [
      'Organization',
      'Teamwork & Collaboration',
      'Microsoft Office',
      'Customer Service',
      'Time Management',
      'Communication'
    ].join('\\n');
    const reordered = prioritizeResumeSkillsForJob(original, 'Customer Care Representative', '');

    expect(reordered).toBe([
      'Customer Service',
      'Teamwork & Collaboration',
      'Time Management',
      'Communication',
      'Organization',
      'Microsoft Office'
    ].join('\\n'));
    expect(validateSkillListRewrite(original, reordered ?? '')).toBe(true);
  });
});
