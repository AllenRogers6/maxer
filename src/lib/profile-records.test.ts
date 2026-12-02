import { describe, expect, it } from 'vitest';
import {
  moveProfileCollectionEntry,
  parseProfileCollection,
  serializeProfileCollection,
  updateProfileCollectionEntry,
  validateProfileCollection,
  type ProfileCollectionEntry
} from './profile-records.js';

describe('structured profile collections', () => {
  it('round-trips projects with role, link, and bullet details', () => {
    const source = [
      'MiniCleaning booking website',
      'Role / context: Developer',
      'Link: https://example.com',
      '• Built a responsive booking flow.',
      '• Added pricing and service details.'
    ].join('\n');
    const parsed = parseProfileCollection(source, 'projects');
    expect(parsed[0]).toMatchObject({
      title: 'MiniCleaning booking website',
      subtitle: 'Developer',
      url: 'https://example.com'
    });
    expect(serializeProfileCollection(parsed, 'projects')).toBe(source);
  });

  it('parses volunteer organizations and award issuers without merging records', () => {
    const volunteer = parseProfileCollection(
      'Food shelf volunteer\nOrganization: Community Pantry\nDate: 2023–2024\n• Sorted donations\n\nEvent helper\nOrganization: City Library',
      'volunteer'
    );
    expect(volunteer).toHaveLength(2);
    expect(volunteer[0]).toMatchObject({ title: 'Food shelf volunteer', subtitle: 'Community Pantry', date: '2023–2024' });

    const awards = parseProfileCollection('Academic honors\nIssuing organization: Northstar High School\nDate: 2024', 'awards');
    expect(awards[0]).toMatchObject({ title: 'Academic honors', subtitle: 'Northstar High School', date: '2024' });
  });

  it('keeps plain text blocks available and preserves details while editing', () => {
    const parsed = parseProfileCollection('Personal project\nA short paragraph with context.\nA second line.', 'projects');
    const updated = updateProfileCollectionEntry(parsed, 0, { title: 'Personal project (updated)' });
    expect(updated[0]?.details).toBe('A short paragraph with context.\nA second line.');
    expect(parsed[0]?.title).toBe('Personal project');
  });

  it('keeps legacy bullet-only entries editable without dropping their text', () => {
    const parsed = parseProfileCollection('• Built a small scheduling tool.\\n• Maintained the source repository.', 'projects');
    expect(parsed[0]?.title).toBe('Unlabeled project 1');
    expect(parsed[0]?.details).toBe('• Built a small scheduling tool.\\n• Maintained the source repository.');
    expect(validateProfileCollection(parsed, 'projects')).toBe(true);
    expect(serializeProfileCollection(parsed, 'projects')).toContain('Maintained the source repository.');
  });

  it('moves records without mutating their source entries', () => {
    const entries: ProfileCollectionEntry[] = [
      { id: 'a', title: 'First', subtitle: '', date: '', url: '', details: '' },
      { id: 'b', title: 'Second', subtitle: '', date: '', url: '', details: '' }
    ];
    expect(moveProfileCollectionEntry(entries, 1, -1).map((entry) => entry.title)).toEqual(['Second', 'First']);
    expect(entries.map((entry) => entry.title)).toEqual(['First', 'Second']);
  });

  it('rejects incomplete records, invalid links, and oversized content', () => {
    expect(validateProfileCollection([
      { id: 'one', title: '', subtitle: 'Organization', date: '', url: '', details: '' }
    ], 'volunteer')).toBe(false);
    expect(validateProfileCollection([
      { id: 'one', title: 'Project', subtitle: '', date: '', url: 'javascript:alert(1)', details: '' }
    ], 'projects')).toBe(false);
    expect(validateProfileCollection([
      { id: 'one', title: 'Award', subtitle: '', date: '', url: '', details: 'x'.repeat(6000) }
    ], 'awards')).toBe(false);
  });
});
