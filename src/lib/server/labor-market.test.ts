import { describe, expect, it } from 'vitest';
import { parseBlsOccupationalOpenings } from './labor-market.js';

const sourceTable = `
<table>
  <thead><tr>
    <th>2025 National Employment Matrix title</th>
    <th>2025 National Employment Matrix code</th>
    <th>Occupation type</th>
    <th>Employment, 2025</th>
    <th>Employment, 2035</th>
    <th>Employment distribution, percent, 2025</th>
    <th>Employment distribution, percent, 2035</th>
    <th>Employment change, numeric, 2025–35</th>
    <th>Employment change, percent, 2025–35</th>
    <th>Percent self-employed, 2025</th>
    <th>Occupational openings, 2025–35 annual average</th>
    <th>Median annual wage, dollars, 2025</th>
  </tr></thead>
  <tbody>
    <tr><td>All occupations</td><td>00-0000</td><td>Summary</td><td>170,280.8</td><td>176,198.5</td><td>100</td><td>100</td><td>5,917.6</td><td>3.5</td><td>5.8</td><td>17,461.8</td><td>50,980</td></tr>
    <tr><td>Software developers</td><td>15-1252</td><td>Line item</td><td>1,717.8</td><td>1,892.6</td><td>1</td><td>1.1</td><td>174.7</td><td>10.2</td><td>1.5</td><td>95.3</td><td>135,980</td></tr>
    <tr><td>Registered nurses</td><td>29-1141</td><td>Line item</td><td>3,465.4</td><td>3,660.1</td><td>2</td><td>2.1</td><td>194.7</td><td>5.6</td><td>2.5</td><td>180.8</td><td>97,550</td></tr>
    <tr><td>Management occupations</td><td>11-0000</td><td>Summary</td><td>13,683.4</td><td>14,527.6</td><td>8</td><td>8.2</td><td>844.2</td><td>6.2</td><td>14.4</td><td>1,081.7</td><td>126,520</td></tr>
    <tr><td>Stockers and order fillers</td><td>53-7065</td><td>Line item</td><td>2,804.3</td><td>3,055.0</td><td>1.6</td><td>1.7</td><td>250.7</td><td>8.9</td><td>0.2</td><td>250.7</td><td>37,330</td></tr>
  </tbody>
</table>`;

describe('BLS national occupational demand', () => {
  it('ranks detailed occupations by projected annual openings and skips summary rows', () => {
    expect(parseBlsOccupationalOpenings(sourceTable)).toEqual([
      {
        title: 'Stockers and order fillers',
        soc: '53-7065',
        annualOpenings: 250700,
        medianAnnualWage: 37330,
        growthPercent: 8.9
      },
      {
        title: 'Registered nurses',
        soc: '29-1141',
        annualOpenings: 180800,
        medianAnnualWage: 97550,
        growthPercent: 5.6
      },
      {
        title: 'Software developers',
        soc: '15-1252',
        annualOpenings: 95300,
        medianAnnualWage: 135980,
        growthPercent: 10.2
      }
    ]);
  });

  it('rejects pages when the expected official openings table is missing', () => {
    expect(() => parseBlsOccupationalOpenings('<html><body>No data</body></html>'))
      .toThrow('BLS occupational projections did not contain the expected openings table.');
  });
});
