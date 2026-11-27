import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  getResumeBuilderDocument,
  listResumeBuilderDocuments,
  ResumeBuilderDocumentError,
  saveResumeBuilderDocument
} from './resume-builder-documents.js';

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

const content = {
  fullName: 'Jordan Taylor',
  email: 'jordan@example.com',
  phone: '612-555-0100',
  location: 'Minneapolis, MN',
  targetTitle: 'Customer Support Associate',
  targetEmployer: 'Example Company',
  summary: 'Customer support professional.',
  skills: 'Communication\nMicrosoft Excel',
  experience: 'Support Associate — Example Company\n2022 - Present',
  education: 'High School Diploma',
  certifications: '',
  city: 'Minneapolis',
  state: 'MN',
  postalCode: '55401',
  country: 'United States',
  linkedinUrl: '',
  portfolioUrl: '',
  githubUrl: '',
  otherLinks: '',
  projects: '',
  volunteerExperience: '',
  awards: '',
  languages: ''
};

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
  showPageNumbers: true
};

const input = {
  title: 'Jordan Taylor — Customer Support Associate',
  content,
  sections: [
    { id: 'summary', title: 'Professional Summary', visible: true },
    { id: 'experience', title: 'Work Experience', visible: true },
    { id: 'skills', title: 'Skills', visible: true }
  ],
  template: 'modern' as const,
  design,
  sourceKind: 'profile' as const,
  sourceId: null
};

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-resume-builder-documents-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  getDatabase().sqlite.prepare('DELETE FROM resume_builder_documents').run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('saved Resume Studio documents', () => {
  it('persists and lists generated content, sections, design, and source metadata', () => {
    const saved = saveResumeBuilderDocument(input);
    expect(saved).toMatchObject({
      title: input.title,
      content,
      sections: input.sections,
      template: 'modern',
      design,
      sourceKind: 'profile',
      sourceId: null,
      version: 1
    });
    expect(getResumeBuilderDocument(saved.id)).toEqual(saved);
    expect(listResumeBuilderDocuments()).toEqual([saved]);
  });

  it('persists the independent custom canvas template', () => {
    const saved = saveResumeBuilderDocument({
      ...input,
      template: 'custom',
      design: {
        ...design,
        pagePattern: 'grid',
        structure: 'left-rail',
        sectionStyle: 'outlined',
        pageFrame: 'double'
      }
    });
    expect(saved.template).toBe('custom');
    expect(saved.design.pagePattern).toBe('grid');
    expect(saved.design.structure).toBe('left-rail');
    expect(saved.design.sectionStyle).toBe('outlined');
    expect(getResumeBuilderDocument(saved.id)).toEqual(saved);
  });

  it('increments versions and rejects stale edits instead of overwriting newer work', () => {
    const saved = saveResumeBuilderDocument(input);
    const changed = saveResumeBuilderDocument({
      ...input,
      id: saved.id,
      expectedVersion: saved.version,
      title: 'Updated resume',
      content: { ...content, summary: 'Updated summary.' }
    });
    expect(changed.version).toBe(2);
    expect(changed.content.summary).toBe('Updated summary.');
    expect(() => saveResumeBuilderDocument({
      ...input,
      id: saved.id,
      expectedVersion: saved.version,
      title: 'Stale update'
    })).toThrowError(ResumeBuilderDocumentError);
    expect(getResumeBuilderDocument(saved.id)?.title).toBe('Updated resume');
  });
});
