import { describe, expect, it } from 'vitest';
import { getOnetOccupation, onetTitleSimilarity } from './onet-title-taxonomy.js';

describe('O*NET title taxonomy', () => {
  it('maps common equivalent titles to the same SOC occupation', () => {
    expect(getOnetOccupation('Customer Service Rep')?.code).toBe('43-4051.00');
    expect(getOnetOccupation('Contact Center Representative')?.code).toBe('43-4051.00');
    expect(getOnetOccupation('Help Desk Analyst')?.code).toBe('15-1232.00');
    expect(getOnetOccupation('Warehouse Worker')?.code).toBe('53-7062.00');
    expect(getOnetOccupation('Administrative Assistant')?.code).toBe('43-6014.00');
  });

  it('uses the same taxonomy mapping when comparing synonymous roles', () => {
    expect(onetTitleSimilarity('Customer Service Rep', 'Customer Support Agent')).toBe(1);
    expect(onetTitleSimilarity('Help Desk Analyst', 'Computer User Support Specialists')).toBe(1);
    expect(onetTitleSimilarity('Warehouse Worker', 'Retail Salesperson')).toBe(0);
  });

});
