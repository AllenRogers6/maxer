import { describe, expect, it } from 'vitest';
import { buildStructuredResumeEntries, normalizeStructuredResumeProfile, restoreStructuredResumeProfile } from './structured-resume.js';

describe('structured resume evidence', () => {
  const profile = {
    fullName: 'Jordan Taylor', email: '', phone: '', location: '',
    summary: 'Customer support professional.',
    skills: 'Customer service\nMicrosoft Excel, Scheduling',
    experience: 'Retail Associate - Northstar Market\n2023 - Present\n• Assisted customers and processed transactions.\n• Updated inventory records.',
    education: 'High School Diploma - Northstar High School',
    certifications: 'CPR and First Aid',
    projects: '', volunteerExperience: '', awards: '', languages: ''
  };

  it('creates stable role, bullet, skill, education, and certification records with exact evidence', () => {
    const first = buildStructuredResumeEntries(profile, 'resume-id');
    const second = buildStructuredResumeEntries(profile, 'resume-id');
    expect(first).toEqual(second);
    expect(first.find((entry) => entry.entryType === 'experience')?.title).toBe('Retail Associate');
    expect(first.filter((entry) => entry.entryType === 'experience_bullet')).toHaveLength(2);
    expect(first.find((entry) => entry.entryType === 'experience_bullet')?.sourceText).toContain('Assisted customers');
    expect(first.find((entry) => entry.value === 'Microsoft Excel')?.category).toBe('tool');
    expect(first.some((entry) => entry.section === 'education')).toBe(true);
    expect(first.some((entry) => entry.section === 'certifications')).toBe(true);
    expect(first.every((entry) => entry.sourceResumeId === 'resume-id' && entry.evidenceHash.length === 64)).toBe(true);
  });

  it('extracts employment dates from inline and separate resume headers', () => {
    const entries = buildStructuredResumeEntries({
      ...profile,
      experience: [
        'Senior Visual Designer — Acme Studio | Jan 2020 – Present',
        '• Led visual design for consumer products.',
        'Product Designer',
        'Northstar Labs',
        '2017 - 2019',
        '• Built product prototypes.',
        'Operations Analyst | 2020-01 to 2023-06',
        '• Produced operational reports.'
      ].join('\n')
    }).filter((entry) => entry.entryType === 'experience');
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({
      title: 'Senior Visual Designer',
      organization: 'Acme Studio',
      startDate: 'Jan 2020',
      endDate: 'Present'
    });
    expect(entries[1]).toMatchObject({
      title: 'Product Designer',
      organization: 'Northstar Labs',
      startDate: '2017',
      endDate: '2019'
    });
    expect(entries[2]).toMatchObject({
      title: 'Operations Analyst',
      organization: null,
      startDate: '2020-01',
      endDate: '2023-06'
    });
  });

  it('rebuilds editor fields from normalized entries without duplicating role bullets', () => {
    const normalized = normalizeStructuredResumeProfile(profile);
    expect(normalized.experience).toBe(profile.experience);
    expect(normalized.skills).toBe('Customer service\nMicrosoft Excel\nScheduling');
    expect(normalized.education).toBe(profile.education);
    expect(normalized.certifications).toBe(profile.certifications);
  });

  it('restores structured rows as the profile source instead of stale free-text fields', () => {
    const entries = buildStructuredResumeEntries(profile);
    const stale = {
      ...profile,
      skills: 'outdated skill',
      experience: 'outdated role',
      education: 'outdated education'
    };
    const restored = restoreStructuredResumeProfile(stale, entries);
    expect(restored.skills).toBe(profile.skills.replace('Microsoft Excel, Scheduling', 'Microsoft Excel\nScheduling'));
    expect(restored.experience).toBe(profile.experience);
    expect(restored.education).toBe(profile.education);
    expect(restored.certifications).toBe(profile.certifications);
  });

  it('indexes projects, volunteer work, and awards as complete records', () => {
    const groupedProfile = {
      ...profile,
      projects: [
        'Maxer desktop application',
        'Role / context: Developer',
        'Date: 2026',
        '• Built local-first resume and job-tracking workflows.'
      ].join('\\n') + '\\n\\n' + [
        'MiniCleaning booking website',
        'Role / context: Developer',
        '• Built a responsive service-booking flow.'
      ].join('\\n'),
      volunteerExperience: [
        'Food shelf volunteer',
        'Organization: Community Pantry',
        'Date: 2024',
        '• Sorted and distributed donations.'
      ].join('\\n'),
      awards: [
        'Academic honors',
        'Issuing organization: Northstar High School',
        'Date: 2024'
      ].join('\\n')
    };

    const entries = buildStructuredResumeEntries(groupedProfile);
    expect(entries.filter((entry) => entry.entryType === 'project')).toHaveLength(2);
    expect(entries.filter((entry) => entry.entryType === 'volunteer')).toHaveLength(1);
    expect(entries.filter((entry) => entry.entryType === 'award')).toHaveLength(1);
    expect(entries.find((entry) => entry.entryType === 'project')?.sourceText)
      .toBe(groupedProfile.projects.split('\\n\\n')[0]);

    const normalized = normalizeStructuredResumeProfile(groupedProfile);
    expect(normalized.projects).toBe(groupedProfile.projects);
    expect(normalized.volunteerExperience).toBe(groupedProfile.volunteerExperience);
    expect(normalized.awards).toBe(groupedProfile.awards);

    const restored = restoreStructuredResumeProfile({
      ...groupedProfile,
      projects: 'stale project',
      volunteerExperience: 'stale volunteer',
      awards: 'stale award'
    }, entries);
    expect(restored.projects).toBe(groupedProfile.projects);
    expect(restored.volunteerExperience).toBe(groupedProfile.volunteerExperience);
    expect(restored.awards).toBe(groupedProfile.awards);
  });

  it('keeps identical evidence identifiers stable when unrelated sections change', () => {
    const before = buildStructuredResumeEntries(profile).find((entry) => entry.value === 'Microsoft Excel');
    const after = buildStructuredResumeEntries({ ...profile, summary: 'A changed summary.' }).find((entry) => entry.value === 'Microsoft Excel');
    expect(after?.id).toBe(before?.id);
  });
});
