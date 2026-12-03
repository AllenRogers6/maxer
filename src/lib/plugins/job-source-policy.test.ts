import { describe, expect, it } from 'vitest';
import { isPluginReadableJobSource } from './job-source-policy.js';

describe('plugin-readable source policy', () => {
  it('allows ordinary sources and jobs without source metadata', () => {
    expect(isPluginReadableJobSource('Greenhouse, Lever')).toBe(true);
    expect(isPluginReadableJobSource('')).toBe(true);
    expect(isPluginReadableJobSource(null)).toBe(true);
    expect(isPluginReadableJobSource(undefined)).toBe(true);
  });

  it('excludes restricted providers even when a job has multiple sources', () => {
    expect(isPluginReadableJobSource('Remotive')).toBe(false);
    expect(isPluginReadableJobSource('Greenhouse, Remotive')).toBe(false);
    expect(isPluginReadableJobSource('Himalayas, Lever')).toBe(false);
    expect(isPluginReadableJobSource('Greenhouse, Lever')).toBe(true);
  });
});
