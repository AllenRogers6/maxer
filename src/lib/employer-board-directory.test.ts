import { describe, expect, it } from 'vitest';
import { EMPLOYER_BOARD_DIRECTORY, EMPLOYER_BOARD_DIRECTORY_AS_OF } from './employer-board-directory.js';

describe('employer board directory', () => {
  it('contains at least 3,000 ranked employer boards', () => {
    expect(EMPLOYER_BOARD_DIRECTORY.length).toBeGreaterThanOrEqual(3000);
    expect(EMPLOYER_BOARD_DIRECTORY.filter((entry) => entry.openJobs !== null).length).toBeGreaterThanOrEqual(3000);
    expect(EMPLOYER_BOARD_DIRECTORY_AS_OF).toMatch(/^2026-\d{2}-\d{2}$/);
  });

  it('has unique provider and board identifiers', () => {
    const ids = EMPLOYER_BOARD_DIRECTORY.map((entry) => entry.id);
    const keys = EMPLOYER_BOARD_DIRECTORY.map((entry) => entry.kind + ':' + entry.identifier.toLowerCase());
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(keys).size).toBe(keys.length);
    expect(EMPLOYER_BOARD_DIRECTORY.every((entry) => entry.name.trim() && entry.identifier.trim())).toBe(true);
  });

  it('includes all connected employer-board providers', () => {
    expect(new Set(EMPLOYER_BOARD_DIRECTORY.map((entry) => entry.kind))).toEqual(
      new Set(['greenhouse', 'lever', 'ashby'])
    );
  });

  it('uses valid identifiers for each supported provider', () => {
    expect(EMPLOYER_BOARD_DIRECTORY.every((entry) => {
      const pattern = entry.kind === 'lever'
        ? /^[a-z0-9][a-z0-9._-]{0,79}$/i
        : /^[a-z0-9][a-z0-9_-]{0,79}$/i;
      return pattern.test(entry.identifier);
    })).toBe(true);
  });

  it('ranks the data-backed boards by reported open postings', () => {
    const ranked = EMPLOYER_BOARD_DIRECTORY.filter((entry) => entry.openJobs !== null);
    for (let index = 1; index < ranked.length; index += 1) {
      expect(ranked[index - 1]!.openJobs!).toBeGreaterThanOrEqual(ranked[index]!.openJobs!);
    }
  });
});
