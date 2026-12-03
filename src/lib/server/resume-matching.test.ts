import { describe, expect, it } from 'vitest';
import { matchesRequirementPhrase, rankRequirementEvidence, scoreRequirementEvidence } from './resume-matching.js';

describe('shared resume requirement matching', () => {
  it('matches canonical skills through aliases without partial-word matches', () => {
    expect(matchesRequirementPhrase('Processed customer support requests.', 'customer service')).toBe(true);
    expect(matchesRequirementPhrase('Updated spreadsheet records.', 'Microsoft Excel')).toBe(true);
    expect(matchesRequirementPhrase('Maintained a database.', 'data entry')).toBe(false);
  });

  it('does not interpret ordinary uses of Go as the programming language', () => {
    expect(matchesRequirementPhrase('Ready to go and start immediately.', 'Go')).toBe(false);
    expect(matchesRequirementPhrase('Built backend services with Go modules.', 'Go')).toBe(true);
    expect(matchesRequirementPhrase('Developed APIs in Golang.', 'Go')).toBe(true);
  });

  it('maps multi-word responsibilities through weighted token overlap', () => {
    const ranked = rankRequirementEvidence(
      [{ text: 'Resolve customer questions', weight: 4 }],
      [{ id: 'support-bullet', source: 'experience', text: 'Answered customer questions at the service desk.' }]
    );
    expect(ranked[0]).toMatchObject({ requirement: 'Resolve customer questions', id: 'support-bullet', matchScore: 2.67 });
  });

  it('counts equivalent requirements once using the highest-priority weight', () => {
    const evidence = 'Resolved customer support requests and documented outcomes.';
    const single = scoreRequirementEvidence(evidence, [
      { text: 'customer service', weight: 5 }
    ]);
    const repeated = scoreRequirementEvidence(evidence, [
      { text: 'customer service', weight: 3 },
      { text: 'customer support', weight: 5 },
      { text: 'customer service', weight: 1 }
    ]);

    expect(repeated.score).toBe(single.score);
    expect(repeated.matched).toEqual(['customer support']);
  });

  it('weights requirement overlap and returns exact source provenance', () => {
    const evidence = [
      { id: 'bullet-1', source: 'experience', text: 'Resolved customer support requests and documented outcomes.' },
      { id: 'skill-1', source: 'skills', text: 'Microsoft Excel' }
    ];
    const ranked = rankRequirementEvidence([
      { text: 'customer service', weight: 5 },
      { text: 'Microsoft Excel', weight: 3 },
      { text: 'guest services', weight: 1 }
    ], evidence);
    expect(ranked).toMatchObject([
      { requirement: 'customer service', id: 'bullet-1', weight: 5 },
      { requirement: 'Microsoft Excel', id: 'skill-1', weight: 3 }
    ]);
    const score = scoreRequirementEvidence(evidence[0]!.text, [
      { text: 'customer service', weight: 5 },
      { text: 'documentation', weight: 2 }
    ]);
    expect(score.score).toBeGreaterThan(0);
    expect(score.matched).toContain('customer service');
  });
});
