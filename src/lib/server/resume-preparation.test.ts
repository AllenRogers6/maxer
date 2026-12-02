import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { updateConfirmedResumeProfile } from './resumes.js';
import { listStructuredResumeEntries } from './structured-resume.js';
import { createResumeTailoring, type ResumeTailoring } from './resume-tailorings.js';
import { renderDocumentPdf, renderDocumentText, type DocumentBlock } from './document-rendering.js';
import {
  buildEvidenceGraph,
  confirmRepeatedUnknownSkill,
  createResumeEvidenceSnippet,
  evidenceGraphCsv,
  lintAtsPdf,
  listRepeatedUnknownSkills,
  listResumeEvidenceSnippets,
  refreshResumeEvidenceSnippet,
  reuseResumeEvidenceSnippet
} from './resume-preparation.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

const baseProfile: ExtractedResumeProfile = {
  fullName: 'Jordan Taylor',
  email: 'jordan@example.com',
  phone: '612-555-0100',
  location: 'Minneapolis, MN',
  summary: 'Customer service professional with retail and front-desk experience.',
  skills: 'Customer service\nMicrosoft Excel\nScheduling',
  experience: [
    'Retail Associate - Northstar Market | 2023 - Present',
    '• Assisted customers and processed transactions.',
    '• Updated inventory and restocked merchandise.'
  ].join('\n'),
  education: 'High School Diploma - Northstar High School',
  certifications: 'CPR and First Aid'
};

function insertJob(title: string, description: string): string {
  const id = randomUUID();
  const now = new Date().toISOString();
  getDatabase().sqlite.prepare(
    "INSERT INTO job_postings (id, canonical_key, title, employer_name, description_text, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)"
  ).run(id, 'resume-preparation-' + id, title, 'Example Co', description, now, now);
  return id;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-resume-preparation-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('resume preparation intelligence', () => {
  it('lints exported PDFs, maps supported evidence, requires explicit skill confirmation, versions snippets, and caches tailoring safely', async () => {
    updateConfirmedResumeProfile(baseProfile);

    const blocks: DocumentBlock[] = [
      { type: 'title', text: 'Jordan Taylor' },
      { type: 'subtitle', text: 'jordan@example.com | Minneapolis, MN' },
      { type: 'heading', text: 'PROFESSIONAL SUMMARY' },
      { type: 'paragraph', text: baseProfile.summary },
      { type: 'heading', text: 'WORK EXPERIENCE' },
      { type: 'role', text: 'Retail Associate - Northstar Market' },
      { type: 'date', text: '2023 - Present' },
      { type: 'bullet', text: 'Assisted customers and processed transactions.' }
    ];
    const sourceText = renderDocumentText(blocks);
    const pdf = renderDocumentPdf(blocks, 'Jordan Taylor', 'ats');
    const ats = await lintAtsPdf(sourceText, pdf);
    expect(ats.score).toBeGreaterThan(70);
    expect(ats.textCoverage).toBeGreaterThan(90);
    expect(ats.readingOrder).toBeGreaterThan(90);
    expect(ats.headings.missing).toEqual([]);
    expect(ats.dates.missing).toEqual([]);
    expect(ats.fonts.recognized).toBe(true);

    const originalEntry = listStructuredResumeEntries(getDatabase().sqlite)
      .find((entry) => entry.entryType === 'experience_bullet');
    expect(originalEntry).toBeDefined();
    const snippet = createResumeEvidenceSnippet({
      sourceEntryId: originalEntry!.id,
      snippetText: 'Assisted customers and processed transactions',
      reviewed: true
    });
    expect(snippet.stale).toBe(false);
    expect(() => createResumeEvidenceSnippet({
      sourceEntryId: originalEntry!.id,
      snippetText: 'Unsupported new achievement',
      reviewed: true
    })).toThrow(/exact excerpt/);

    updateConfirmedResumeProfile({
      ...baseProfile,
      experience: baseProfile.experience.replace(
        'Assisted customers and processed transactions.',
        'Assisted customers and processed transactions efficiently.'
      )
    });
    const staleSnippet = listResumeEvidenceSnippets().find((item) => item.id === snippet.id)!;
    expect(staleSnippet.stale).toBe(true);
    expect(staleSnippet.previousSourceText).not.toBe(staleSnippet.currentSourceText);
    expect(() => reuseResumeEvidenceSnippet(snippet.id)).toThrow(/stale/);
    expect(refreshResumeEvidenceSnippet(snippet.id, true).stale).toBe(false);
    expect(reuseResumeEvidenceSnippet(snippet.id).snippetText).toBe(snippet.snippetText);

    const currentBullet = listStructuredResumeEntries(getDatabase().sqlite)
      .find((entry) => entry.entryType === 'experience_bullet')!;
    const graph = buildEvidenceGraph({
      analysis: {
        requirementCoverage: [{
          requirement: 'Assisted customers',
          category: 'responsibility',
          supported: true,
          status: 'supported',
          evidence: [currentBullet.sourceText]
        }],
        experienceEvidence: [{
          text: currentBullet.sourceText.replace(/^\s*[•●▪◦*-]\s+/, ''),
          sourceEntryId: currentBullet.id,
          relevanceScore: 1,
          matchedRequirements: ['Assisted customers'],
          priority: 1
        }]
      }
    } as unknown as ResumeTailoring);
    expect(graph).toContainEqual(expect.objectContaining({
      requirement: 'Assisted customers',
      evidenceId: currentBullet.id,
      status: 'supported'
    }));
    const csv = evidenceGraphCsv(graph);
    expect(csv).toContain('"requirement","category","status","evidence_id"');
    expect(csv).toContain(currentBullet.id);
    expect(csv).toContain('Assisted customers');
    expect(evidenceGraphCsv([{ requirement: '=1+1', category: 'skill', status: 'supported', evidenceId: 'safe-id', section: 'skills', bullet: '=HYPERLINK("https://example.com")', evidenceHash: 'a'.repeat(64) }])).toContain(`"'=1+1"`);

    const skillJobs = ['one', 'two', 'three'].map(() => insertJob(
      'Warehouse Associate',
      'Required skills: forklift operation and inventory tracking.'
    ));
    for (const [index, jobId] of skillJobs.entries()) {
      const now = new Date(Date.now() + index).toISOString();
      getDatabase().sqlite.prepare(
        'INSERT INTO resume_tailorings (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        randomUUID(),
        jobId,
        JSON.stringify(baseProfile),
        JSON.stringify({ title: 'Warehouse Associate', employerName: 'Example Co', descriptionText: 'Required skills: forklift operation and inventory tracking.' }),
        '{}',
        JSON.stringify({ requirements: { skills: ['Forklift operation'] }, jobTermsNotFoundInProfile: ['Forklift operation'] }),
        'draft',
        now,
        now
      );
    }
    expect(listRepeatedUnknownSkills()).toContainEqual(expect.objectContaining({ skill: 'Forklift operation', jobCount: 3 }));
    const confirmation = confirmRepeatedUnknownSkill('Forklift operation');
    expect(confirmation.profileSkills).toContain('Forklift operation');
    expect(listRepeatedUnknownSkills().some((item) => item.skill === 'Forklift operation')).toBe(false);

    const cacheJob = insertJob('Customer Service Associate', 'Customer service and Microsoft Excel experience preferred.');
    const first = createResumeTailoring(cacheJob, 'standard', 'draft', 'ats');
    const second = createResumeTailoring(cacheJob, 'standard', 'draft', 'ats');
    expect(first.content).toEqual(second.content);
    expect(first.analysis.changeBudget!.changedUnits).toBeLessThanOrEqual(first.analysis.changeBudget!.maximumChangedUnits);
    const extreme = createResumeTailoring(cacheJob, 'extreme', 'draft', 'ats');
    expect(extreme.analysis.intensity).toBe('extreme');
    updateConfirmedResumeProfile({ ...baseProfile, summary: baseProfile.summary + ' Updated profile.' });
    const changedProfile = createResumeTailoring(cacheJob, 'standard', 'draft', 'ats');
    expect(changedProfile.content.summary).toContain('Updated profile.');
    getDatabase().sqlite.prepare('UPDATE job_postings SET description_text = ? WHERE id = ?')
      .run('Customer service and Microsoft Excel experience required.', cacheJob);
    const changedPosting = createResumeTailoring(cacheJob, 'standard', 'draft', 'ats');
    expect(changedPosting.analysis.hasJobDescription).toBe(true);
    const cacheCount = getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM resume_tailoring_cache WHERE template LIKE ?'
    ).get('ats:%') as { count: number };
    expect(cacheCount.count).toBe(4);
    expect(getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM resume_tailorings WHERE job_posting_id = ?')
      .get(cacheJob) as { count: number }).toMatchObject({ count: 5 });
  }, 30_000);

  it('traces a complete project record as one source for a supported requirement', () => {
    const projects = [
      'Project coordination dashboard',
      'Role / context: Developer',
      'Date: 2025',
      '• Coordinated project activities and documented milestones.'
    ].join('\\n');
    updateConfirmedResumeProfile({ ...baseProfile, projects });

    const projectEntry = listStructuredResumeEntries(getDatabase().sqlite)
      .find((entry) => entry.entryType === 'project');
    expect(projectEntry?.sourceText).toBe(projects);

    const graph = buildEvidenceGraph({
      analysis: {
        requirementCoverage: [{
          requirement: 'Project coordination',
          category: 'responsibility',
          supported: true,
          status: 'supported',
          evidence: [projects]
        }],
        experienceEvidence: []
      }
    } as unknown as ResumeTailoring);

    expect(graph).toContainEqual(expect.objectContaining({
      requirement: 'Project coordination',
      evidenceId: projectEntry?.id,
      section: 'projects',
      bullet: projects
    }));
  });
});
