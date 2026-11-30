import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dataRoot = resolve(process.env.MAXER_DATA_DIR?.trim() || '.playwright-data');
mkdirSync(dataRoot, { recursive: true, mode: 0o700 });
const exactDataDirectory = process.env.MAXER_PLAYWRIGHT_EXACT_DATA_DIR?.trim();
const dataDirectory = exactDataDirectory
  ? resolve(exactDataDirectory)
  : mkdtempSync(join(dataRoot, 'maxer-e2e-'));
if (exactDataDirectory) {
  rmSync(dataDirectory, { recursive: true, force: true });
  mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
}

const seed = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/seed-playwright-data.ts'], {
  cwd: process.cwd(),
  env: { ...process.env, MAXER_DATA_DIR: dataDirectory },
  stdio: 'inherit'
});
if (seed.error || seed.status !== 0) {
  rmSync(dataDirectory, { recursive: true, force: true });
  throw seed.error ?? new Error('Could not seed the isolated Playwright database.');
}

const server = spawn(process.execPath, ['--env-file-if-exists=.env', 'scripts/start.mjs'], {
  cwd: process.cwd(),
  env: { ...process.env, MAXER_DATA_DIR: dataDirectory },
  stdio: 'inherit'
});

function cleanup() {
  rmSync(dataDirectory, { recursive: true, force: true });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.kill(signal));
}

server.once('error', (failure) => {
  cleanup();
  process.stderr.write('Unable to start the Playwright test server.\n');
  process.stderr.write(failure.message + '\n');
  process.exitCode = 1;
});

server.once('exit', (code, signal) => {
  cleanup();
  process.exitCode = code ?? (signal ? 1 : 0);
});
