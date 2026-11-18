import { spawn } from 'node:child_process';
import process from 'node:process';

if (Number(process.versions.node.split('.')[0]) < 26) {
  throw new Error('Maxer requires Node.js 26.13 or newer. Use the project Node version before starting Electron.');
}

const env = {
  ...process.env,
  MAXER_DEV_SERVER_URL: 'http://127.0.0.1:5173',
  MAXER_NODE_PATH: process.execPath
};
const server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], {
  env,
  stdio: 'inherit',
  shell: process.platform === 'win32'
});
const electron = spawn('npm', ['exec', '--yes', '--package=electron@45.3.4', '--', 'electron', '.'], {
  env,
  stdio: 'inherit',
  shell: process.platform === 'win32'
});

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  server.kill('SIGTERM');
  electron.kill('SIGTERM');
  process.exitCode = code;
}
server.once('error', (error) => { console.error(error); stop(1); });
electron.once('error', (error) => { console.error(error); stop(1); });
server.once('exit', (code) => { if (!stopping) stop(code ?? 1); });
electron.once('exit', (code) => { if (!stopping) stop(code ?? 0); });
process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));
