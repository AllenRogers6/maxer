import { describe, expect, it } from 'vitest';
import {
  moveProfileExperienceEntry,
  parseProfileExperience,
  serializeProfileExperience,
  updateProfileExperienceEntry
} from './profile-experience.js';

describe('structured profile work history editing', () => {
  it('parses common role, employer, date, and bullet layouts', () => {
    const entries = parseProfileExperience([
      'Senior Visual Designer — Acme Studio | Jan 2020 – Present',
      '• Led visual design for consumer products.',
      '• Built accessible design systems.',
      'Product Designer',
      'Northstar Labs',
      '2017 - 2019',
      '• Built product prototypes.'
    ].join('\n'));

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      title: 'Senior Visual Designer',
      organization: 'Acme Studio',
      startDate: 'Jan 2020',
      current: true,
      details: ['Led visual design for consumer products.', 'Built accessible design systems.']
    });
    expect(entries[1]).toMatchObject({
      title: 'Product Designer',
      organization: 'Northstar Labs',
      startDate: '2017',
      endDate: '2019',
      current: false,
      details: ['Built product prototypes.']
    });
  });

  it('round-trips an editable profile without losing role details', () => {
    const source = [
      'Retail Associate - Northstar Market',
      '2023 - Present',
      '• Assisted customers and processed transactions.',
      '• Updated inventory records.',
      'Warehouse Associate — Example Logistics | 2020 - 2022',
      '• Picked, packed, and shipped orders.'
    ].join('\n');
    const entries = parseProfileExperience(source);
    const restored = parseProfileExperience(serializeProfileExperience(entries));

    expect(restored.map(({ title, organization, startDate, endDate, current, details }) =>
      ({ title, organization, startDate, endDate, current, details })
    )).toEqual(entries.map(({ title, organization, startDate, endDate, current, details }) =>
      ({ title, organization, startDate, endDate, current, details })
    ));
  });

  it('supports editing and reordering roles without mutating the original list', () => {
    const original = parseProfileExperience([
      'First Support Associate — First Employer',
      '2022 - 2023',
      '• First accomplishment',
      'Second Support Associate — Second Employer',
      '2020 - 2022',
      '• Second accomplishment'
    ].join('\n'));
    const edited = updateProfileExperienceEntry(original, 0, { title: 'Updated Role' });
    const reordered = moveProfileExperienceEntry(edited, 0, 1);

    expect(original[0]?.title).toBe('First Support Associate');
    expect(edited[0]?.title).toBe('Updated Role');
    expect(reordered.map((item) => item.title)).toEqual(['Second Support Associate', 'Updated Role']);
    expect(reordered.map((item) => item.id)).toEqual(['experience-0', 'experience-1']);
    expect(moveProfileExperienceEntry(original, 0, -1)).toEqual(original);
  });

  it('recognizes a following title/date pair without consuming sentence-like details', () => {
    const entries = parseProfileExperience([
      'Retail Associate — Northstar Market',
      '2023 - Present',
      'Assisted customers and processed transactions.',
      'Customer Support Representative',
      '2020 - 2022',
      'Resolved customer service requests.'
    ].join('\n'));

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      title: 'Retail Associate',
      organization: 'Northstar Market',
      details: ['Assisted customers and processed transactions.']
    });
    expect(entries[1]).toMatchObject({
      title: 'Customer Support Representative',
      startDate: '2020',
      endDate: '2022',
      details: ['Resolved customer service requests.']
    });
  });

  it('does not turn an untouched empty position into a fake Experience entry', () => {
    const empty: import('./profile-experience.js').ProfileExperienceEntry = {
      id: 'empty',
      title: '',
      organization: '',
      startDate: '',
      endDate: '',
      current: false,
      details: []
    };
    expect(serializeProfileExperience([empty])).toBe('');
  });

  it('preserves free-form lines rather than silently dropping them', () => {
    const source = 'Seasonal Associate\nIndependent Retail Store\n2021 - 2022\nHandled opening and closing duties.';
    const entries = parseProfileExperience(source);
    expect(entries[0]).toMatchObject({
      title: 'Seasonal Associate',
      organization: 'Independent Retail Store',
      startDate: '2021',
      endDate: '2022',
      details: ['Handled opening and closing duties.']
    });
    expect(serializeProfileExperience(entries)).toContain('Handled opening and closing duties.');
  });
});
