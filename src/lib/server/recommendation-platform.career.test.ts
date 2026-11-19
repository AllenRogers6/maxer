import { describe, expect, it } from 'vitest';
import { parseOnetCareerInterestRows, parseOnetTaskRows } from './recommendation-platform.js';

describe('O*NET career discovery data', () => {
  it('imports the six Occupational Interest profile scores and ignores high-point labels', () => {
    const csv = [
      'O*NET-SOC Code,Title,Element ID,Element Name,Scale ID,Scale Name,Data Value,Date,Domain Source',
      '29-1141.00,Registered Nurses,1.A.1.a.1,Realistic,OI,Occupational Interests,4.2,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.2,Investigative,OI,Occupational Interests,3.8,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.3,Artistic,OI,Occupational Interests,2.1,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.4,Social,OI,Occupational Interests,5.6,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.5,Enterprising,OI,Occupational Interests,3.2,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.6,Conventional,OI,Occupational Interests,4.9,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.7,Social,IH,High-Point Code,S,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.8,Unknown,OI,Occupational Interests,3.0,2026-01,Analyst'
    ].join('\n');
    expect(parseOnetCareerInterestRows(csv)).toEqual([
      { code: '29-1141.00', interest: 'R', score: 4.2 },
      { code: '29-1141.00', interest: 'I', score: 3.8 },
      { code: '29-1141.00', interest: 'A', score: 2.1 },
      { code: '29-1141.00', interest: 'S', score: 5.6 },
      { code: '29-1141.00', interest: 'E', score: 3.2 },
      { code: '29-1141.00', interest: 'C', score: 4.9 }
    ]);
  });

  it('preserves quoted task text and classifies core and supplemental statements', () => {
    const csv = [
      'O*NET-SOC Code,Title,Task ID,Task,Task Type',
      '29-1141.00,Registered Nurses,1,"Administer medications, treatments, and immunizations.",Core',
      '29-1141.00,Registered Nurses,2,Maintain patient records.,Supplemental'
    ].join('\n');
    expect(parseOnetTaskRows(csv)).toEqual([
      { code: '29-1141.00', id: '1', text: 'Administer medications, treatments, and immunizations.', type: 'Core' },
      { code: '29-1141.00', id: '2', text: 'Maintain patient records.', type: 'Supplemental' }
    ]);
  });
});
