import { spawn } from 'node:child_process';
import process from 'node:process';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 26 || (major === 26 && minor < 13)) {
  throw new Error('Maxer requires Node.js 26.13 or newer. Use the project Node version before starting Electron.');
}

const env = {
  ...process.env,
  MAXER_DEV_SERVER_URL: 'http://127.0.0.1:5173',
  MAXER_NODE_PATH: process.execPath
};
const children = [];
let stopping = false;

function launch(command, args) {
  const child = spawn(command, args, {
    env,
    stdio: 'inherit',
    detached: process.platform !== 'win32',
    shell: process.platform === 'win32',
    windowsHide: true
  });
  children.push(child);
  return child;
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    try {
      if (process.platform === 'win32') child.kill('SIGTERM');
      else process.kill(-child.pid, 'SIGTERM');
    } catch {}
  }
  process.exitCode = code;
}

async function waitForVite(child) {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('Vite exited before becoming ready.');
    try {
      const response = await fetch(env.MAXER_DEV_SERVER_URL, { signal: AbortSignal.timeout(1000) });
      if (response.status < 500) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Vite did not become ready within 120 seconds.');
}



const server = launch('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', '5173', '--strictPort']);
server.once('error', (error) => { console.error(error); stop(1); });

try {
  await waitForVite(server);
  const worker = launch('npm', ['run', 'worker']);
  worker.once('exit', (code) => {
    if (code && !stopping) console.error(`Maxer scheduler exited with code ${code}.`);
  });
  const electron = launch('npm', ['exec', '--yes', '--package=electron@45.3.4', '--', 'electron', '.']);
  electron.once('error', (error) => { console.error(error); stop(1); });
  electron.once('exit', (code) => stop(code ?? 0));
  server.once('exit', (code) => stop(code ?? 1));
} catch (error) {
  console.error(error);
  stop(1);
}

process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));
