import { describe, expect, it } from 'vitest';
import { buildCoverLetterEvidenceParagraphs } from './cover-letters.js';

describe('cover-letter evidence paragraph mapping', () => {
  it('maps the two highest-priority requirements to their selected profile evidence', () => {
    const paragraphs = buildCoverLetterEvidenceParagraphs([
      { requirement: 'customer issue resolution', evidence: 'Resolved customer complaints and documented outcomes.', source: 'experience' },
      { requirement: 'spreadsheet proficiency', evidence: 'Microsoft Excel', source: 'skills' },
      { requirement: 'inventory management', evidence: 'Maintained stock records.', source: 'experience' }
    ]);

    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]).toContain('customer issue resolution');
    expect(paragraphs[0]).toContain('Resolved customer complaints and documented outcomes.');
    expect(paragraphs[1]).toContain('spreadsheet proficiency');
    expect(paragraphs[1]).toContain('Microsoft Excel.');
    expect(paragraphs[0]).not.toBe(paragraphs[1]);
  });

  it('uses the correct source label and removes duplicate terminal punctuation', () => {
    expect(buildCoverLetterEvidenceParagraphs([
      { requirement: 'required education', evidence: 'Bachelor of Arts...', source: 'education' },
      { requirement: 'professional certification', evidence: 'CPR and First Aid!', source: 'certifications' }
    ])).toEqual([
      'The clearest match for required education is reflected in my education: Bachelor of Arts.',
      'I can also address professional certification through my certifications: CPR and First Aid.'
    ]);
  });

  it('returns no more than two paragraphs', () => {
    expect(buildCoverLetterEvidenceParagraphs([
      { requirement: 'one', evidence: 'Evidence one', source: 'skills' },
      { requirement: 'two', evidence: 'Evidence two', source: 'experience' },
      { requirement: 'three', evidence: 'Evidence three', source: 'experience' }
    ])).toHaveLength(2);
  });
});
