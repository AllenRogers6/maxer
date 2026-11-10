import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

const dataDirectory = process.env.MAXER_DATA_DIR?.trim() || resolve('.playwright-data');
rmSync(dataDirectory, { recursive: true, force: true });

const server = spawn(process.execPath, ['--env-file-if-exists=.env', 'build/index.js'], {
  cwd: process.cwd(),
  env: process.env,
  stdio: 'inherit'
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.kill(signal));
}

server.once('error', (failure) => {
  process.stderr.write('Unable to start the Playwright test server.\n');
  process.stderr.write(failure.message + '\n');
  process.exitCode = 1;
});

server.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
