import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  deleteResumeBuilderDesign,
  resumeBuilderDesignSchema,
  resumeDesignOptionsSchema,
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
  headingAlignment: 'center' as const,
  dateAlignment: 'left' as const,
  bulletStyle: 'arrow' as const,
  bulletIndent: 14,
  sectionSpacing: 16,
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
      studioKind: 'resume',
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
      studioKind: 'resume',
      name: 'First design',
      description: '',
      template: 'ats',
      design
    });
    const updated = saveResumeBuilderDesign({
      id: saved.id,
      studioKind: 'resume',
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
      studioKind: 'resume',
      expectedVersion: saved.version,
      name: 'Stale update',
      description: '',
      template: 'ats',
      design
    })).toThrowError(ResumeBuilderDesignError);
    expect(deleteResumeBuilderDesign(saved.id, 'resume')).toBe(true);
    expect(getResumeBuilderDesign(saved.id)).toBeNull();
    expect(listResumeBuilderDesigns()).toEqual([]);
  });

  it('does not delete a design for an invalid or unknown identifier', () => {
    expect(deleteResumeBuilderDesign('not-a-uuid')).toBe(false);
    expect(deleteResumeBuilderDesign('00000000-0000-4000-8000-000000000000')).toBe(false);
  });

  it('keeps CV and Resume design libraries isolated', () => {
    const resumeDesign = saveResumeBuilderDesign({
      studioKind: 'resume',
      name: 'Resume layout',
      description: '',
      template: 'modern',
      design
    });
    const cvDesign = saveResumeBuilderDesign({
      studioKind: 'cv',
      name: 'Academic CV layout',
      description: '',
      template: 'academic',
      design
    });

    expect(listResumeBuilderDesigns('resume')).toEqual([resumeDesign]);
    expect(listResumeBuilderDesigns('cv')).toEqual([cvDesign]);
    const cvInput = { studioKind: 'cv' as const, name: 'CV design', description: '', template: 'academic' as const, design };
    expect(resumeBuilderDesignSchema.safeParse(cvInput).success).toBe(true);
    expect(resumeBuilderDesignSchema.safeParse({ ...cvInput, template: 'modern' }).success).toBe(false);
    expect(resumeBuilderDesignSchema.safeParse({ ...cvInput, studioKind: 'resume' }).success).toBe(false);
    expect(deleteResumeBuilderDesign(resumeDesign.id, 'cv')).toBe(false);
    expect(() => saveResumeBuilderDesign({
      id: resumeDesign.id,
      studioKind: 'cv',
      expectedVersion: resumeDesign.version,
      name: 'Cross-studio overwrite',
      description: '',
      template: 'academic',
      design
    })).toThrowError(ResumeBuilderDesignError);
    expect(getResumeBuilderDesign(resumeDesign.id)).toEqual(resumeDesign);
  });

  it('accepts a blank custom canvas and defaults missing new options for older designs', () => {
    const parsed = resumeDesignOptionsSchema.safeParse(design);
    expect(parsed).toMatchObject({
      success: true,
      data: { pagePattern: 'none', structure: 'single', sectionStyle: 'plain' }
    });
    const custom = saveResumeBuilderDesign({
      studioKind: 'resume',
      name: 'Independent canvas',
      description: 'Not based on a preset.',
      template: 'custom',
      design: {
        ...design,
        pagePattern: 'waves',
        structure: 'right-rail',
        sectionStyle: 'numbered',
        pageFrame: 'corners'
      }
    });
    expect(custom.template).toBe('custom');
    expect(custom.design.pagePattern).toBe('waves');
    expect(custom.design.structure).toBe('right-rail');
    expect(custom.design.sectionStyle).toBe('numbered');
    expect(getResumeBuilderDesign(custom.id)).toEqual(custom);
  });

});
