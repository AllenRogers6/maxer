import { spawn } from 'node:child_process';

const nodeOptions = [process.env.NODE_OPTIONS, '--import=tsx'].filter(Boolean).join(' ');
const child = spawn(process.execPath, [
  'node_modules/playwright/cli.js',
  'test',
  ...process.argv.slice(2)
], {
  cwd: process.cwd(),
  env: { ...process.env, NODE_OPTIONS: nodeOptions },
  stdio: 'inherit',
  windowsHide: true
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => child.kill(signal));
}

child.once('error', (error) => {
  process.stderr.write('Unable to launch Playwright E2E tests.\\n' + error.message + '\\n');
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
