import { describe, expect, it } from 'vitest';
import {
  employerSourcePriority,
  isLikelyStale,
  isRemoteRegionAllowed,
  parseRemoteRegion
} from './discovery-intelligence.js';

describe('discovery intelligence policy helpers', () => {
  it('identifies explicit remote work regions without guessing from generic remote labels', () => {
    expect(parseRemoteRegion('Remote – US only')).toBe('US');
    expect(parseRemoteRegion('Remote in Canada')).toBe('CA');
    expect(parseRemoteRegion('Remote, United Kingdom')).toBe('GB');
    expect(parseRemoteRegion('Remote')).toBeNull();
    expect(parseRemoteRegion('Minneapolis, MN')).toBeNull();
  });

  it('keeps unknown remote regions eligible and applies US-only only to known regions', () => {
    expect(isRemoteRegionAllowed('US', 'us-only')).toBe(true);
    expect(isRemoteRegionAllowed('CA', 'us-only')).toBe(false);
    expect(isRemoteRegionAllowed(null, 'us-only')).toBe(true);
    expect(isRemoteRegionAllowed('CA', 'any')).toBe(true);
  });

  it('flags old or repeatedly reposted listings without treating closed jobs as likely stale', () => {
    const now = Date.parse('2026-11-23T12:00:00.000Z');
    expect(isLikelyStale({ postedAt: '2026-07-01T00:00:00.000Z' }, now)).toBe(true);
    expect(isLikelyStale({ postedAt: '2026-11-01T00:00:00.000Z', repostCount: 2 }, now)).toBe(true);
    expect(isLikelyStale({ postedAt: '2026-11-01T00:00:00.000Z' }, now)).toBe(false);
    expect(isLikelyStale({ status: 'closed', repostCount: 4 }, now)).toBe(false);
  });

  it('prefers employer ATS sources over aggregators when selecting canonical records', () => {
    expect(employerSourcePriority('greenhouse')).toBeLessThan(employerSourcePriority('adzuna'));
    expect(employerSourcePriority('lever')).toBeLessThan(employerSourcePriority('remoteok'));
    expect(employerSourcePriority('unknown')).toBeGreaterThan(employerSourcePriority('greenhouse'));
  });
});
