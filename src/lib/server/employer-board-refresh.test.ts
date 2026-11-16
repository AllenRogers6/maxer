import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { refreshEmployerBoardDirectory } from './employer-board-refresh.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let directory: string | undefined;

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'maxer-employer-refresh-'));
  process.env.MAXER_DATA_DIR = directory;
  getDatabase();
});
afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (directory) rmSync(directory, { recursive: true, force: true });
});

describe('employer board freshness refresh', () => {
  it('creates the freshness table and respects bounded batches', async () => {
    const result = await refreshEmployerBoardDirectory(0);
    expect(result.checked).toBeLessThanOrEqual(20);
    expect(getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM employer_board_verifications').get()).toHaveProperty('count');
  });
});
