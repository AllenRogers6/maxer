import { describe, expect, it } from 'vitest';
import {
  EMPLOYER_BOARD_DIRECTORY,
  EMPLOYER_BOARD_DIRECTORY_AS_OF,
  EMPLOYER_BOARD_DIRECTORY_LIVE_COUNT,
  EMPLOYER_BOARD_DIRECTORY_EMPTY_COUNT,
  EMPLOYER_BOARD_DIRECTORY_CURATED_COUNT
} from './employer-board-directory.js';

describe('employer board directory', () => {
  it('contains every verified live and empty board in the source snapshot', () => {
    expect(EMPLOYER_BOARD_DIRECTORY.filter((entry) => !entry.curated)).toHaveLength(22122);
    expect(EMPLOYER_BOARD_DIRECTORY_LIVE_COUNT).toBe(18164);
    expect(EMPLOYER_BOARD_DIRECTORY_EMPTY_COUNT).toBe(3958);
    expect(EMPLOYER_BOARD_DIRECTORY_CURATED_COUNT).toBe(40);
    expect(EMPLOYER_BOARD_DIRECTORY_AS_OF).toBe('2026-09-03');
    expect(EMPLOYER_BOARD_DIRECTORY).toHaveLength(22162);
  });

  it('has unique provider and board identifiers', () => {
    const ids = EMPLOYER_BOARD_DIRECTORY.map((entry) => entry.id);
    const keys = EMPLOYER_BOARD_DIRECTORY.map((entry) => entry.kind + ':' + entry.identifier.toLowerCase());
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(keys).size).toBe(keys.length);
    expect(EMPLOYER_BOARD_DIRECTORY.every((entry) => entry.name.trim() && entry.identifier.trim())).toBe(true);
  });

  it('includes indexed ATS providers, Workday, Workable, and career pages', () => {
    expect(new Set(EMPLOYER_BOARD_DIRECTORY.map((entry) => entry.kind))).toEqual(
      new Set(['greenhouse', 'lever', 'ashby', 'breezy', 'recruitee', 'teamtailor', 'workday', 'workable', 'career_page'])
    );
  });

  it('uses provider-specific valid board identifiers', () => {
    expect(EMPLOYER_BOARD_DIRECTORY.every((entry) => {
      if (entry.kind === 'workday') return /^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/[a-z0-9_-]+$/i.test(entry.identifier);
      if (entry.kind === 'career_page') return entry.careersUrl.startsWith('https://');
      const pattern = entry.kind === 'lever' || entry.kind === 'ashby'
        ? /^[a-z0-9][a-z0-9._-]{0,79}$/i
        : /^[a-z0-9][a-z0-9_-]{0,79}$/i;
      return pattern.test(entry.identifier);
    })).toBe(true);
    expect(EMPLOYER_BOARD_DIRECTORY.find((entry) => entry.name === 'Walmart')?.kind).toBe('career_page');
    expect(EMPLOYER_BOARD_DIRECTORY.find((entry) => entry.name === 'Target')?.kind).toBe('workday');
    expect(EMPLOYER_BOARD_DIRECTORY.find((entry) => entry.name === "Kohl's")?.kind).toBe('workday');
    expect(EMPLOYER_BOARD_DIRECTORY.find((entry) => entry.name === 'Nordstrom')?.kind).toBe('workday');
    expect(EMPLOYER_BOARD_DIRECTORY.find((entry) => entry.name === 'Blufox Mobile')?.kind).toBe('workable');
  });

  it('sorts live boards by current open posting count ahead of empty boards', () => {
    for (let index = 1; index < EMPLOYER_BOARD_DIRECTORY.length; index += 1) {
      expect(EMPLOYER_BOARD_DIRECTORY[index - 1]!.openJobs ?? -1)
        .toBeGreaterThanOrEqual(EMPLOYER_BOARD_DIRECTORY[index]!.openJobs ?? -1);
    }
    expect(EMPLOYER_BOARD_DIRECTORY[0]?.status).toBe('live');
    expect(EMPLOYER_BOARD_DIRECTORY.find((entry) => entry.status === 'empty')?.openJobs).toBe(0);
  });

  it('marks fallback company labels when only a board slug was available', () => {
    expect(EMPLOYER_BOARD_DIRECTORY.some((entry) => entry.nameFromSlug)).toBe(true);
    expect(EMPLOYER_BOARD_DIRECTORY.some((entry) => !entry.nameFromSlug && !entry.curated)).toBe(true);
  });
});
