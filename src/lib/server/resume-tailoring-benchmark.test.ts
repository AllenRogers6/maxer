import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { updateConfirmedResumeProfile } from './resumes.js';
import { createResumeTailoring } from './resume-tailorings.js';
import { buildStructuredResumeEntries } from './structured-resume.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';
import { deleteWorkspaceData } from './data-management.js';

type BenchmarkCase = {
  name: string;
  profile: ExtractedResumeProfile;
  jobTitle: string;
  description: string;
  expectedSkill: string;
};

const cases: BenchmarkCase[] = [
  {
    name: 'customer support',
    profile: {
      fullName: 'Jordan Taylor', email: 'jordan@example.com', phone: '', location: 'Minneapolis, MN',
      summary: 'Customer support professional with retail experience.',
      skills: 'Customer service\nScheduling\nMicrosoft Excel\nInventory management',
      experience: [
        'Customer Support Associate — Northstar Market', '2022 - 2024',
        '• Answered customer questions at the service desk.',
        '• Processed customer transactions and documented requests.',
        '• Updated inventory and restocked merchandise.'
      ].join('\n'),
      education: 'High School Diploma — Northstar High School', certifications: 'CPR and First Aid'
    },
    jobTitle: 'Customer Support Associate',
    description: [
      'Required:', '• Customer support', '• Scheduling', '• Microsoft Excel',
      'Preferred:', '• Zendesk',
      'Responsibilities:', '• Resolve customer questions', '• Document customer interactions',
      '• Process customer transactions', 'Work authorization required.'
    ].join('\n'),
    expectedSkill: 'Customer service'
  },
  {
    name: 'IT help desk',
    profile: {
      fullName: 'Morgan Lee', email: 'morgan@example.com', phone: '', location: 'St. Paul, MN',
      summary: 'Entry-level IT support candidate with hands-on troubleshooting experience.',
      skills: 'Windows\nActive Directory\nTroubleshooting\nTicket management\nPowerShell',
      experience: [
        'IT Support Assistant — Campus Technology Center', '2023 - 2025',
        '• Troubleshot Windows workstation and printer issues.',
        '• Resolved support tickets and documented each resolution.',
        '• Assisted users with account access and password resets.'
      ].join('\n'),
      education: 'Associate of Applied Science — Information Technology', certifications: ''
    },
    jobTitle: 'IT Help Desk Technician',
    description: [
      'Required:', '• Windows support', '• Active Directory', '• Troubleshooting',
      '• Ticket management', 'Preferred:', '• PowerShell',
      'Responsibilities:', '• Resolve desktop support incidents', '• Document ticket resolutions'
    ].join('\n'),
    expectedSkill: 'Windows'
  },
  {
    name: 'administrative coordination',
    profile: {
      fullName: 'Casey Rivera', email: 'casey@example.com', phone: '', location: 'Bloomington, MN',
      summary: 'Administrative assistant experienced in scheduling and office coordination.',
      skills: 'Appointment scheduling\nCalendar management\nMicrosoft Excel\nData entry\nWritten communication',
      experience: [
        'Administrative Assistant — Lakeside Services', '2021 - 2024',
        '• Coordinated appointments and maintained shared calendars.',
        '• Entered customer records and updated spreadsheet reports.',
        '• Prepared meeting materials and answered incoming calls.'
      ].join('\n'),
      education: 'High School Diploma — Lakeside High School', certifications: ''
    },
    jobTitle: 'Administrative Coordinator',
    description: [
      'Required:', '• Appointment scheduling', '• Microsoft Excel', '• Data entry',
      'Responsibilities:', '• Maintain calendars', '• Prepare reports and meeting materials'
    ].join('\n'),
    expectedSkill: 'Appointment scheduling'
  },
  {
    name: 'warehouse operations',
    profile: {
      fullName: 'Riley Chen', email: 'riley@example.com', phone: '', location: 'Maple Grove, MN',
      summary: 'Warehouse associate experienced in inventory and order fulfillment.',
      skills: 'Inventory management\nOrder processing\nShipping and receiving\nSafety procedures',
      experience: [
        'Warehouse Associate — Northstar Distribution', '2022 - 2025',
        '• Tracked inventory and reconciled stock discrepancies.',
        '• Picked, packed, and processed outgoing customer orders.',
        '• Received deliveries and organized warehouse storage areas.'
      ].join('\n'),
      education: 'High School Diploma — Northstar High School', certifications: ''
    },
    jobTitle: 'Warehouse Operations Associate',
    description: [
      'Required:', '• Inventory management', '• Order processing',
      'Responsibilities:', '• Pick and pack customer orders', '• Receive and organize deliveries',
      'Preferred:', '• Forklift certification'
    ].join('\n'),
    expectedSkill: 'Inventory management'
  },
  {
    name: 'junior software engineering',
    profile: {
      fullName: 'Alex Morgan', email: 'alex@example.com', phone: '', location: 'Minneapolis, MN',
      summary: 'Junior software developer with project experience building web applications.',
      skills: 'TypeScript\nJavaScript\nNode.js\nREST APIs\nGit\nReact',
      experience: [
        'Software Development Intern — Northstar Labs', '2024 - 2025',
        '• Built REST API endpoints with Node.js and TypeScript.',
        '• Added React components and improved form validation.',
        '• Reviewed pull requests and resolved Git merge conflicts.'
      ].join('\n'),
      education: 'Bachelor of Science — Computer Science', certifications: ''
    },
    jobTitle: 'Junior Software Engineer',
    description: [
      'Required:', '• TypeScript', '• Node.js', '• REST API development', '• Git',
      'Responsibilities:', '• Build and maintain web application features',
      '• Review code and resolve defects', 'Preferred:', '• React'
    ].join('\n'),
    expectedSkill: 'TypeScript'
  },
  {
    name: 'healthcare administration',
    profile: {
      fullName: 'Taylor Brooks', email: 'taylor@example.com', phone: '', location: 'Minneapolis, MN',
      summary: 'Patient services coordinator experienced in clinic scheduling and records support.',
      skills: ['Appointment scheduling', 'Patient intake', 'Electronic health records', 'Insurance verification', 'Confidential records'].join('\n'),
      experience: [
        'Patient Services Coordinator — Northstar Family Clinic', '2022 - 2025',
        '• Scheduled appointments and maintained provider calendars.',
        '• Verified patient demographics and updated confidential records.',
        '• Entered referral and insurance information into the electronic health record system.'
      ].join('\n'),
      education: 'Associate of Applied Science — Health Information Technology',
      certifications: 'HIPAA privacy training'
    },
    jobTitle: 'Healthcare Administration Assistant',
    description: [
      'Required:', '• Appointment scheduling', '• Patient intake', '• Electronic health records',
      'Responsibilities:', '• Verify patient and insurance information', '• Maintain confidential patient records',
      '• Coordinate referrals and provider calendars', 'Preferred:', '• Medical terminology'
    ].join('\n'),
    expectedSkill: 'Appointment scheduling'
  },
  {
    name: 'skilled trades and facilities maintenance',
    profile: {
      fullName: 'Jamie Patel', email: 'jamie@example.com', phone: '', location: 'Brooklyn Park, MN',
      summary: 'Facilities maintenance helper experienced in preventive maintenance and safe tool use.',
      skills: ['Preventive maintenance', 'Hand and power tools', 'Safety procedures', 'Work order documentation', 'Equipment inspection'].join('\n'),
      experience: [
        'Facilities Maintenance Helper — Northstar Property Services', '2021 - 2025',
        '• Assisted technicians with scheduled preventive maintenance.',
        '• Used hand and power tools while following site safety procedures.',
        '• Inspected equipment and documented completed work orders.'
      ].join('\n'),
      education: 'High School Diploma — Northstar High School',
      certifications: 'OSHA-10 safety training'
    },
    jobTitle: 'Facilities Maintenance Technician',
    description: [
      'Required:', '• Preventive maintenance', '• Hand and power tools', '• Safety procedures',
      'Responsibilities:', '• Inspect and maintain facility equipment', '• Complete work order documentation',
      'Preferred:', '• HVAC troubleshooting'
    ].join('\n'),
    expectedSkill: 'Preventive maintenance'
  }
];

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function insertJob(jobTitle: string, description: string): string {
  const id = randomUUID();
  const now = new Date().toISOString();
  getDatabase().sqlite.prepare(
    "INSERT INTO job_postings (id, canonical_key, title, employer_name, description_text, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)"
  ).run(id, 'resume-quality-' + id, jobTitle, 'Benchmark Employer', description, now, now);
  return id;
}

function lines(value: string): string[] {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).toSorted();
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-resume-quality-'));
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

describe('resume tailoring quality benchmark', () => {
  for (const benchmark of cases) {
    it(`preserves evidence and prioritizes relevant material for ${benchmark.name}`, () => {
      updateConfirmedResumeProfile(benchmark.profile);
      const jobId = insertJob(benchmark.jobTitle, benchmark.description);
      const first = createResumeTailoring(jobId, 'standard', 'draft', 'ats');
      const second = createResumeTailoring(jobId, 'standard', 'draft', 'ats');

      const sourceSkills = lines(benchmark.profile.skills);
      const outputSkills = lines(first.content.skills);
      expect(outputSkills).toEqual(sourceSkills);
      expect(first.analysis.matchedSkills).toContain(benchmark.expectedSkill);
      expect(first.analysis.matchedSkills.every((skill) => sourceSkills.includes(skill))).toBe(true);

      expect(lines(first.content.experience)).toEqual(lines(benchmark.profile.experience));
      expect(first.content.summary).toBe(benchmark.profile.summary.trim());
      expect(first.content.education).toBe(benchmark.profile.education);
      expect(first.content.certifications).toBe(benchmark.profile.certifications);

      const sourceEntries = buildStructuredResumeEntries(benchmark.profile);
      const sourceEntryIds = new Set(sourceEntries.map((entry) => entry.id));
      const sourceBullets = new Set(sourceEntries
        .filter((entry) => entry.entryType === 'experience_bullet')
        .map((entry) => entry.sourceText.replace(/^\s*[•●▪◦*-]\s+/, '').trim()));

      expect(first.analysis.experienceEvidence.length).toBeGreaterThan(0);
      for (const evidence of first.analysis.experienceEvidence) {
        expect(evidence.sourceEntryId).toBeTruthy();
        expect(sourceEntryIds.has(evidence.sourceEntryId ?? '')).toBe(true);
        expect(sourceBullets.has(evidence.text)).toBe(true);
      }

      for (const requirement of first.analysis.requirementCoverage) {
        expect(['supported', 'not_supported', 'unknown']).toContain(requirement.status);
        expect(requirement.supported).toBe(requirement.status === 'supported');
        expect(requirement.status !== 'supported' || requirement.evidence.length > 0).toBe(true);
      }

      const budget = first.analysis.changeBudget;
      expect(budget).toBeDefined();
      expect(budget!.changedUnits).toBeLessThanOrEqual(budget!.maximumChangedUnits);
      expect(budget!.maximumChangedUnits).toBe(Math.floor(budget!.totalUnits * budget!.percentageLimit));
      expect(second.content).toEqual(first.content);
      expect(second.analysis).toEqual(first.analysis);
    });
  }

  it('prioritizes complete project, volunteer, and award records without rewriting their contents', () => {
    const profile = {
      ...cases[0]!.profile,
      skills: ['Excel', 'Scheduling', 'Data entry', 'Customer service', 'Typing', 'Filing', 'Documentation', 'Time management'].join('\n'),
      experience: [
        'Administrative Assistant — Northstar Services',
        '2021 - 2024',
        '• Prepared daily materials and maintained records.',
        '• Assisted visitors at the front desk.',
        '• Updated internal files and sorted supplies.',
        '• Maintained organized work areas.',
        '• Completed routine administrative tasks.'
      ].join('\n'),
      projects: [
        'Personal blog\nRole / context: Creator\n• Wrote travel posts.',
        'Project coordination dashboard\nRole / context: Independent developer\n• Organized project coordination tasks.'
      ].join('\n\n'),
      volunteerExperience: [
        'Library Helper\nOrganization: City Library\nDate: 2022\n• Shelved books.',
        'Community Outreach Volunteer\nOrganization: Local Pantry\nDate: 2023\n• Coordinated community outreach events.'
      ].join('\n\n'),
      awards: [
        'Perfect attendance\nIssuing organization: Northstar High School\nDate: 2022',
        'Academic research award\nIssuing organization: Northstar High School\nDate: 2024\n• Recognized for academic research.'
      ].join('\n\n')
    };
    updateConfirmedResumeProfile(profile);
    const jobId = insertJob('Program Coordinator', [
      'Required:',
      '• Project coordination',
      '• Community outreach',
      '• Academic research'
    ].join('\n'));

    const tailoring = createResumeTailoring(jobId, 'standard', 'draft', 'ats');

    expect(tailoring.content.projects?.startsWith('Project coordination dashboard')).toBe(true);
    expect(tailoring.content.volunteerExperience?.startsWith('Community Outreach Volunteer')).toBe(true);
    expect(tailoring.content.awards?.startsWith('Academic research award')).toBe(true);
    expect(tailoring.content.projects?.split('\n\n').toSorted()).toEqual(profile.projects!.split('\n\n').toSorted());
    expect(tailoring.content.volunteerExperience?.split('\n\n').toSorted()).toEqual(profile.volunteerExperience!.split('\n\n').toSorted());
    expect(tailoring.content.awards?.split('\n\n').toSorted()).toEqual(profile.awards!.split('\n\n').toSorted());
    const profileRecordIds = new Set(buildStructuredResumeEntries(profile)
      .filter((entry) => entry.entryType === 'project' || entry.entryType === 'volunteer' || entry.entryType === 'award')
      .map((entry) => entry.id));
    expect(tailoring.analysis.profileRecordEvidence?.filter((item) => item.matchedRequirements.length).map((item) => item.section))
      .toEqual(['projects', 'volunteer', 'awards']);
    expect(tailoring.analysis.profileRecordEvidence?.every((item) => profileRecordIds.has(item.sourceEntryId ?? ''))).toBe(true);
    expect(tailoring.analysis.changeDiff?.map((item) => item.section)).toEqual(['projects', 'volunteer', 'awards']);
    expect(tailoring.analysis.changeBudget?.changedUnits).toBe(3);
    expect(tailoring.analysis.changeBudget?.changedUnits).toBeLessThanOrEqual(tailoring.analysis.changeBudget?.maximumChangedUnits ?? 0);
  });

  it('keeps eligibility requirements in the unknown state until the user supplies an answer', () => {
    const benchmark = cases[0]!;
    updateConfirmedResumeProfile(benchmark.profile);
    const jobId = insertJob(benchmark.jobTitle, benchmark.description);
    const tailoring = createResumeTailoring(jobId, 'standard', 'draft', 'ats');
    const eligibility = tailoring.analysis.requirementCoverage.find((item) => item.category === 'eligibility');
    expect(eligibility).toBeDefined();
    expect(eligibility).toMatchObject({ supported: false, status: 'unknown' });
  });
});
