import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildAtsCompatibilityReport } from './resume-preparation.js';
import { createResumeEvidenceSnippet, listResumeEvidenceSnippets, reviewUpdatedResumeEvidenceSnippet } from './resume-snippets.js';
import { updateConfirmedResumeProfile } from './resumes.js';
import { listStructuredResumeEntries } from './structured-resume.js';
import { getDatabase } from './db/index.js';
import { deleteWorkspaceData } from './data-management.js';

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

const profile = {
  fullName: 'Jordan Taylor',
  email: 'jordan@example.com',
  phone: '612-555-0100',
  location: 'Minneapolis, MN',
  summary: 'Customer service professional with retail experience.',
  skills: 'Customer service\nMicrosoft Excel',
  experience: 'Retail Associate - Northstar Market\n2023 - Present\n• Assisted customers and processed transactions.',
  education: 'High School Diploma - Northstar High School',
  certifications: 'CPR and First Aid'
};

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-resume-preparation-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => deleteWorkspaceData());

afterAll(() => {
  getDatabase().sqlite.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('resume preparation intelligence', () => {
  it('scores extracted ATS PDF text for fidelity, order, headings, dates, and font mapping', () => {
    const source = [
      'Jordan Taylor',
      'jordan@example.com | 612-555-0100 | Minneapolis, MN',
      'Customer Service Associate | Example Co',
      'PROFESSIONAL SUMMARY',
      'Customer service professional with retail experience.',
      'SKILLS',
      'Customer service Microsoft Excel',
      'WORK EXPERIENCE',
      'Retail Associate - Northstar Market',
      '2023 - Present',
      'Assisted customers and processed transactions.',
      'EDUCATION',
      'High School Diploma - Northstar High School',
      'CERTIFICATIONS AND LICENSES',
      'CPR and First Aid'
    ].join('\n');
    const fonts = Buffer.from('/FontFile2 /ToUnicode', 'latin1');
    const report = buildAtsCompatibilityReport(source, source, 1, fonts);
    expect(report.score).toBe(100);
    expect(report.grade).toBe('strong');
    expect(report.tokenRecall).toBe(1);
    expect(report.readingOrder).toBe(1);
    expect(report.missingHeadings).toEqual([]);
    expect(report.missingDates).toEqual([]);
    expect(report.embeddedFonts).toBe(true);
    expect(report.unicodeMapping).toBe(true);

    const reordered = buildAtsCompatibilityReport(source, source.split('\n').reverse().join('\n'), 1, Buffer.alloc(0));
    expect(reordered.readingOrder).toBeLessThan(1);
    expect(reordered.score).toBeLessThan(report.score);
    expect(reordered.issues.some((issue) => issue.code === 'unembedded-fonts')).toBe(true);
    expect(reordered.issues.some((issue) => issue.code === 'missing-unicode-map')).toBe(true);
  });

  it('flags a reviewed snippet when its source entry changes and refreshes only after review', () => {
    updateConfirmedResumeProfile(profile);
    const bullet = listStructuredResumeEntries(getDatabase().sqlite).find((entry) =>
      entry.entryType === 'experience_bullet' && entry.sourceText.includes('Assisted customers')
    );
    expect(bullet).toBeTruthy();
    const saved = createResumeEvidenceSnippet(bullet!.id, 'Customer service example');
    expect(saved.snippetText).toBe(bullet!.sourceText);
    expect(saved.isStale).toBe(false);

    updateConfirmedResumeProfile({
      ...profile,
      experience: profile.experience.replace('Assisted customers and processed transactions.', 'Resolved customer questions and processed transactions.')
    });
    const stale = listResumeEvidenceSnippets().find((item) => item.id === saved.id);
    expect(stale?.isStale).toBe(true);
    expect(stale?.currentSourceText).toContain('Resolved customer questions');
    expect(stale?.snippetText).toBe(bullet!.sourceText);

    const reviewed = reviewUpdatedResumeEvidenceSnippet(saved.id);
    expect(reviewed.isStale).toBe(false);
    expect(reviewed.snippetText).toContain('Resolved customer questions');
    expect(reviewed.sourceHash).not.toBe(saved.sourceHash);
  });
});
