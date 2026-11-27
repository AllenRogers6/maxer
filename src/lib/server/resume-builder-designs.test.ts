import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  deleteResumeBuilderDesign,
  getResumeBuilderDesign,
  listResumeBuilderDesigns,
  ResumeBuilderDesignError,
  saveResumeBuilderDesign
} from './resume-builder-designs.js';

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

const design = {
  accentColor: '#0A6164',
  titleColor: '#14292F',
  bodyColor: '#1F292B',
  bodySize: 9.4,
  titleSize: 24,
  subtitleSize: 9,
  headingSize: 10.5,
  margin: 50,
  spacing: 'normal' as const,
  lineSpacing: 1.42,
  paragraphSpacing: 5,
  pageSize: 'letter' as const,
  headerStyle: 'rule' as const,
  headingCase: 'uppercase' as const,
  titleAlignment: 'left' as const,
  headingRule: false,
  showPageNumbers: true,
  sectionIcons: { experience: 'work', skills: 'fact_check' },
  contactIcons: { email: 'mail', phone: 'call' }
};

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-resume-builder-designs-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  getDatabase().sqlite.prepare('DELETE FROM resume_builder_designs').run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('saved Resume Studio designs', () => {
  it('creates and lists named designs with icon and layout settings', () => {
    const saved = saveResumeBuilderDesign({
      name: 'Teal Portfolio',
      description: 'A compact teal design with section icons.',
      template: 'modern',
      design
    });
    expect(saved).toMatchObject({
      name: 'Teal Portfolio',
      description: 'A compact teal design with section icons.',
      template: 'modern',
      design,
      version: 1
    });
    expect(getResumeBuilderDesign(saved.id)).toEqual(saved);
    expect(listResumeBuilderDesigns()).toEqual([saved]);
  });

  it('updates with version checks and deletes without leaving stale entries', () => {
    const saved = saveResumeBuilderDesign({
      name: 'First design',
      description: '',
      template: 'ats',
      design
    });
    const updated = saveResumeBuilderDesign({
      id: saved.id,
      expectedVersion: saved.version,
      name: 'Updated design',
      description: 'Reworked layout.',
      template: 'executive',
      design: { ...design, accentColor: '#123456' }
    });
    expect(updated.version).toBe(2);
    expect(updated.name).toBe('Updated design');
    expect(updated.template).toBe('executive');
    expect(() => saveResumeBuilderDesign({
      id: saved.id,
      expectedVersion: saved.version,
      name: 'Stale update',
      description: '',
      template: 'ats',
      design
    })).toThrowError(ResumeBuilderDesignError);
    expect(deleteResumeBuilderDesign(saved.id)).toBe(true);
    expect(getResumeBuilderDesign(saved.id)).toBeNull();
    expect(listResumeBuilderDesigns()).toEqual([]);
  });

  it('does not delete a design for an invalid or unknown identifier', () => {
    expect(deleteResumeBuilderDesign('not-a-uuid')).toBe(false);
    expect(deleteResumeBuilderDesign('00000000-0000-4000-8000-000000000000')).toBe(false);
  });
});
