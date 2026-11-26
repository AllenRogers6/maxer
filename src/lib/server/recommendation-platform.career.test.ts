import { describe, expect, it } from 'vitest';
import { parseOnetCareerInterestRows, parseOnetJobZoneRows, parseOnetTaskRows, parseOnetWorkValueRows } from './recommendation-platform.js';

describe('O*NET career discovery data', () => {
  it('imports the current four-level O*NET 31.0 Job Zone mapping and rejects invalid zones', () => {
    const csv = [
      'O*NET-SOC Code,Title,Job Zone,Date,Domain Source',
      '15-1252.00,Software Developers,4,2026-01,Analyst',
      '43-4051.00,Customer Service Representatives,2,2026-01,Analyst',
      '47-2111.00,Electricians,3,2026-01,Analyst',
      '35-2011.00,Cooks,1,2026-01,Analyst',
      '99-9999.00,Invalid,5,2026-01,Analyst',
      '99-9998.00,Invalid,0,2026-01,Analyst'
    ].join('\\n');
    expect(parseOnetJobZoneRows(csv)).toEqual([
      { code: '15-1252.00', jobZone: 4 },
      { code: '43-4051.00', jobZone: 2 },
      { code: '47-2111.00', jobZone: 3 },
      { code: '35-2011.00', jobZone: 1 }
    ]);
  });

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
  it('imports only O*NET mean-extent work values from the archived tab-delimited release', () => {
    const tsv = [
      ['O*NET-SOC Code','Element ID','Element Name','Scale ID','Data Value','Date','Domain Source'].join('\t'),
      ['15-1252.00','1.B.2.a','Achievement','EX','5.12','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.b','Working Conditions','EX','4.7','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.c','Independence','EX','6.21','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.d','Recognition','EX','5.6','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.g','Recognition','VH','1','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.e','Relationships','EX','4.25','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.f','Support','EX','4.8','06/2008','Analyst'].join('\t')
    ].join('\n');
    expect(parseOnetWorkValueRows(tsv)).toEqual([
      { code: '15-1252.00', value: 'achievement', score: 5.12 },
      { code: '15-1252.00', value: 'workingConditions', score: 4.7 },
      { code: '15-1252.00', value: 'independence', score: 6.21 },
      { code: '15-1252.00', value: 'recognition', score: 5.6 },
      { code: '15-1252.00', value: 'relationships', score: 4.25 },
      { code: '15-1252.00', value: 'support', score: 4.8 }
    ]);
  });
});
