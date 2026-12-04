import { describe, expect, it } from 'vitest';
import { BLS_OCCUPATIONAL_PROJECTIONS_URL, buildBlsRequestHeaders, buildBlsLaborMarketSnapshot, normalizeBlsLaborMarketSnapshot, parseBlsOccupationalProjections, parseBlsOewsEmployment, selectUnderRadarOccupations, type BlsLaborMarketSnapshot, type MarketOccupation } from './labor-market.js';

const projectionsPage = [
  '<table><thead><tr>',
  '<th>2025 National Employment Matrix title</th><th>2025 National Employment Matrix code</th>',
  '<th>Occupation type</th><th>Employment, 2025</th><th>Employment, 2035</th>',
  '<th>Employment distribution, percent, 2025</th><th>Employment distribution, percent, 2035</th>',
  '<th>Employment change, numeric, 2025–35</th><th>Employment change, percent, 2025–35</th>',
  '<th>Percent self-employed, 2025</th><th>Occupational openings, 2025–35 annual average</th>',
  '<th>Median annual wage, dollars, 2025</th><th>Typical education needed for entry</th><th>Related work experience</th><th>Typical on-the-job training</th></tr></thead><tbody>',
  '<tr><td>Management occupations</td><td>11-0000</td><td>Summary</td><td>13,683.4</td><td>14,527.6</td><td>8</td><td>8.2</td><td>844.2</td><td>6.2</td><td>14.4</td><td>1,081.7</td><td>126,520</td></tr>',
  '<tr><td>General and operations managers</td><td>11-1021</td><td>Line item</td><td>3,599.0</td><td>3,780.3</td><td>2.1</td><td>2.1</td><td>181.3</td><td>5.0</td><td>0.8</td><td>285.0</td><td>105,770</td><td>Bachelor\'s degree</td><td>5 years or more</td><td>None</td></tr>',
  '<tr><td>Registered nurses</td><td>29-1141</td><td>Line item</td><td>3,465.4</td><td>3,660.1</td><td>2</td><td>2.1</td><td>194.7</td><td>5.6</td><td>2.5</td><td>180.8</td><td>97,550</td><td>Bachelor\'s degree</td><td>None</td><td>None</td></tr>',
  '</tbody></table>'
].join('');

const oewsPage = [
  '<html><body><pre>',
  'Occupation                                                              Employment        Mean hourly wage       Mean annual wage    Median hourly wage',
  'General and operations managers......................................... 3,503,020        64.87                  134,940             50.85',
  'Registered nurses....................................................... 3,391,450        45.14                   97,550             39.34',
  '</pre></body></html>'
].join('\n');

describe('BLS national labor-market feeds',()=>{
  it('identifies Maxer and supplies the configured operator contact to BLS',()=>{
    expect(buildBlsRequestHeaders('operator@example.com')).toEqual({
      accept:'text/html,application/xhtml+xml',
      from:'operator@example.com',
      'user-agent':'Maxer/0.1 (+https://github.com/AllenRogers6/maxer; contact: mailto:operator@example.com)'
    });
  });
  it('does not require an operator email for standard BLS requests',()=>{
    expect(buildBlsRequestHeaders('')).toEqual({
      accept:'text/html,application/xhtml+xml',
      'user-agent':'Maxer/0.1 (+https://github.com/AllenRogers6/maxer)'
    });
  });
  it('rejects malformed optional BLS operator contact information',()=>{
    expect(()=>buildBlsRequestHeaders('not-an-email')).toThrow('MAXER_BLS_CONTACT_EMAIL');
    expect(()=>buildBlsRequestHeaders('operator@example.com' + String.fromCharCode(13, 10) + 'X-Test: yes')).toThrow('MAXER_BLS_CONTACT_EMAIL');
  });
  it('uses the public BLS occupational projections and worker characteristics table',()=>{
    expect(BLS_OCCUPATIONAL_PROJECTIONS_URL).toBe('https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm');
  });
  it('parses the official BLS projections database rows, including expandable title links',()=>{
    const html=`<html><body><table><thead><tr>
      <th>Occupation Title</th><th>Occupation Code</th><th>Employment 2025</th><th>Employment 2035</th>
      <th>Employment Change</th><th>Employment Percent Change</th><th>Occupational Openings</th>
      <th>Median Annual Wage</th><th>Education</th><th>Education Code</th><th>Related Experience</th>
      <th>Experience Code</th><th>On-the-job Training</th><th>Training Code</th>
    </tr></thead><tbody><tr>
      <td><a href="/occupation/13-2011">Accountants and auditors</a><div>Show/hide Example Job Titles<ul><li>CPA</li></ul></div></td>
      <td>13-2011</td><td>1,595.2</td><td>1,674.6</td><td>79.4</td><td>5.0</td><td>115.3</td>
      <td>83,680</td><td>Bachelor's degree</td><td>3</td><td>None</td><td>4</td><td>None</td><td>6</td>
    </tr></tbody></table></body></html>`;
    expect(parseBlsOccupationalProjections(html)).toContainEqual(expect.objectContaining({
      title:'Accountants and auditors',soc:'13-2011',employment2025:1595200,
      employment2035:1674600,employmentChange:79400,growthPercent:5,
      annualOpenings:115300,medianAnnualWage:83680,typicalEducation:"Bachelor's degree",
      relatedWorkExperience:'None',typicalOnTheJobTraining:'None'
    }));
  });
  it('parses current BLS pipe-delimited preformatted rows without depending on a single header row',()=>{
    const html=`<html><body><pre>
2025 National Employment Matrix title | 2025 National Employment Matrix code | Occupation type | Employment, 2025 | Employment, 2035 | Employment distribution, percent, 2025 | Employment distribution, percent, 2035 | Employment change, numeric, 2025–35 | Employment change, percent, 2025–35 | Percent self-employed, 2025 | Occupational openings, 2025–35 annual average | Median annual wage, dollars, 2025 | Typical education needed for entry | Work experience in a related occupation | Typical on-the-job training needed to attain competency in the occupation
Accountants and auditors | 13-2011 | Line item | 1,595.2 | 1,674.6 | 0.9 | 1.0 | 79.4 | 5.0 | 5.5 | 115.3 | 83,680 | Bachelor's degree | None | None
</pre></body></html>`;
    expect(parseBlsOccupationalProjections(html)).toContainEqual(expect.objectContaining({
      title:'Accountants and auditors',soc:'13-2011',employment2025:1595200,
      employment2035:1674600,employmentChange:79400,growthPercent:5,
      annualOpenings:115300,medianAnnualWage:83680,typicalEducation:"Bachelor's degree"
    }));
  });
  it('parses detailed projections and skips summary rows',()=>{
    const occupations=parseBlsOccupationalProjections(projectionsPage);
    expect(occupations).toHaveLength(2);
    expect(occupations[0]).toMatchObject({title:'General and operations managers',soc:'11-1021',employment2025:3599000,employment2035:3780300,employmentChange:181300,growthPercent:5,annualOpenings:285000,medianAnnualWage:105770,typicalEducation:"Bachelor's degree",relatedWorkExperience:'5 years or more',typicalOnTheJobTraining:'None'});
  });
  it('includes BLS entry education, related experience, and training fields',()=>{
    const occupation=parseBlsOccupationalProjections(projectionsPage).find((item)=>item.soc==='29-1141');
    expect(occupation).toMatchObject({typicalEducation:"Bachelor's degree",relatedWorkExperience:'None',typicalOnTheJobTraining:'None'});
  });
  it('joins OEWS employment and wages to projection occupations',()=>{
    const projections=parseBlsOccupationalProjections(projectionsPage);
    const employment=parseBlsOewsEmployment(oewsPage,projections);
    expect(employment.get('11-1021')).toEqual({currentEmployment:3503020,annualMeanWage:134940});
    expect(employment.get('29-1141')).toEqual({currentEmployment:3391450,annualMeanWage:97550});
  });
  it('keeps pay and 2025–2035 projections when optional OEWS enrichment is unavailable',()=>{
    const occupations=parseBlsOccupationalProjections(projectionsPage);
    const snapshot=buildBlsLaborMarketSnapshot(occupations,new Map(),24,Date.UTC(2026,10,25),'');
    expect(snapshot.employmentReferencePeriod).toBe('May 2025');
    expect(snapshot.occupations[0]).toMatchObject({
      soc:'11-1021',
      medianAnnualWage:105770,
      growthPercent:5,
      annualOpenings:285000,
      currentEmployment:null,
      annualMeanWage:null
    });
    expect(snapshot.mostEmployed).toEqual([]);
    expect(snapshot.mostOpenings[0]?.annualOpenings).toBeGreaterThan(0);
  });
  it('rebuilds ranking arrays missing from legacy BLS cache snapshots',()=>{
    const projections=parseBlsOccupationalProjections(projectionsPage);
    const snapshot=buildBlsLaborMarketSnapshot(projections,new Map([
      ['11-1021',{currentEmployment:3503020,annualMeanWage:134940}],
      ['29-1141',{currentEmployment:3391450,annualMeanWage:97550}]
    ]),24,Date.UTC(2026,10,25));
    const legacy={...snapshot} as unknown as Record<string,unknown>;
    delete legacy.largestGains;
    delete legacy.mostEmployed;
    delete legacy.mostOpenings;
    delete legacy.underRadar;
    const normalized=normalizeBlsLaborMarketSnapshot(legacy as unknown as BlsLaborMarketSnapshot);

    expect(normalized.largestGains[0]?.employmentChange).toBe(194700);
    expect(normalized.mostEmployed[0]?.currentEmployment).toBe(3503020);
    expect(normalized.mostOpenings[0]?.annualOpenings).toBe(285000);
    expect(normalized.underRadar).toEqual(expect.any(Array));
  });
  it('surfaces high-opening occupations outside the fastest-growth shortlist',()=>{
    const occupations=Array.from({length:8},(_,index):MarketOccupation=>({
      title:'Occupation '+(index+1),soc:'11-'+String(1000+index).slice(-4),employmentType:'Line item',
      employment2025:100000,employment2035:100000+index*1000,employmentChange:index*1000,
      growthPercent:40-index*5,annualOpenings:100000-index*10000,medianAnnualWage:50000,
      currentEmployment:100000,annualMeanWage:50000
    }));
    const selected=selectUnderRadarOccupations(occupations,2);
    expect(selected.map(item=>item.title)).toEqual(['Occupation 3']);
    expect(selected.every(item=>item.annualOpenings>=80000)).toBe(true);
  });
  it('rejects pages without parseable detailed projections rows',()=>{
    expect(()=>parseBlsOccupationalProjections('<html><body>No data</body></html>')).toThrow('BLS occupational projections did not contain parseable detailed occupation rows.');
    expect(parseBlsOewsEmployment('<html><body>No data</body></html>',[])).toEqual(new Map());
  });
});
