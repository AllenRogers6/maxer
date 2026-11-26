import { spawn } from 'node:child_process';
import process from 'node:process';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 26 || (major === 26 && minor < 13)) {
  throw new Error('Maxer requires Node.js 26.13 or newer. Use the project Node version before starting Electron.');
}

const env = {
  ...process.env,
  MAXER_NODE_PATH: process.execPath
};
delete env.MAXER_DEV_SERVER_URL;

const electron = spawn('npm', [
  'exec',
  '--yes',
  '--package=electron@45.3.4',
  '--',
  'electron',
  '.'
], {
  env,
  stdio: 'inherit',
  detached: process.platform !== 'win32',
  shell: process.platform === 'win32',
  windowsHide: true
});

function stop(signal = 'SIGTERM') {
  if (electron.exitCode !== null || !electron.pid) return;
  try {
    if (process.platform === 'win32') electron.kill(signal);
    else process.kill(-electron.pid, signal);
  } catch {}
}

process.once('SIGINT', () => stop('SIGTERM'));
process.once('SIGTERM', () => stop('SIGTERM'));

electron.once('error', (error) => {
  process.stderr.write('Unable to start Maxer desktop development: ' + error.message + '\n');
  process.exitCode = 1;
});
electron.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
