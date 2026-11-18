import { describe, expect, it } from 'vitest';
import { parseBlsOccupationalProjections, parseBlsOewsEmployment } from './labor-market.js';

const projectionsPage = [
  '<table><thead><tr>',
  '<th>2025 National Employment Matrix title</th><th>2025 National Employment Matrix code</th>',
  '<th>Occupation type</th><th>Employment, 2025</th><th>Employment, 2035</th>',
  '<th>Employment distribution, percent, 2025</th><th>Employment distribution, percent, 2035</th>',
  '<th>Employment change, numeric, 2025–35</th><th>Employment change, percent, 2025–35</th>',
  '<th>Percent self-employed, 2025</th><th>Occupational openings, 2025–35 annual average</th>',
  '<th>Median annual wage, dollars, 2025</th></tr></thead><tbody>',
  '<tr><td>Management occupations</td><td>11-0000</td><td>Summary</td><td>13,683.4</td><td>14,527.6</td><td>8</td><td>8.2</td><td>844.2</td><td>6.2</td><td>14.4</td><td>1,081.7</td><td>126,520</td></tr>',
  '<tr><td>General and operations managers</td><td>11-1021</td><td>Line item</td><td>3,599.0</td><td>3,780.3</td><td>2.1</td><td>2.1</td><td>181.3</td><td>5.0</td><td>0.8</td><td>285.0</td><td>105,770</td></tr>',
  '<tr><td>Registered nurses</td><td>29-1141</td><td>Line item</td><td>3,465.4</td><td>3,660.1</td><td>2</td><td>2.1</td><td>194.7</td><td>5.6</td><td>2.5</td><td>180.8</td><td>97,550</td></tr>',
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
  it('parses detailed projections and skips summary rows',()=>{
    const occupations=parseBlsOccupationalProjections(projectionsPage);
    expect(occupations).toHaveLength(2);
    expect(occupations[0]).toMatchObject({title:'General and operations managers',soc:'11-1021',employment2025:3599000,employment2035:3780300,employmentChange:181300,growthPercent:5,annualOpenings:285000,medianAnnualWage:105770});
  });
  it('joins OEWS employment and wages to projection occupations',()=>{
    const projections=parseBlsOccupationalProjections(projectionsPage);
    const employment=parseBlsOewsEmployment(oewsPage,projections);
    expect(employment.get('11-1021')).toEqual({currentEmployment:3503020,annualMeanWage:134940});
    expect(employment.get('29-1141')).toEqual({currentEmployment:3391450,annualMeanWage:97550});
  });
  it('rejects pages without the expected projections table',()=>{
    expect(()=>parseBlsOccupationalProjections('<html><body>No data</body></html>')).toThrow('BLS occupational projections did not contain the expected detailed occupation matrix.');
    expect(parseBlsOewsEmployment('<html><body>No data</body></html>',[])).toEqual(new Map());
  });
});
