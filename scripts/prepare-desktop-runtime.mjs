import { chmod, copyFile, mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import process from 'node:process';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 26 || (major === 26 && minor < 13)) {
  throw new Error('The desktop server runtime must be Node.js 26.13 or newer.');
}

const source = process.env.MAXER_NODE_PATH || process.execPath;
const runtimeDir = resolve('desktop-runtime');
const destination = resolve(runtimeDir, process.platform === 'win32' ? 'node.exe' : 'node');
const browserPath = resolve(runtimeDir, 'browsers');
await mkdir(dirname(destination), { recursive: true });
await rm(destination, { force: true });
await copyFile(source, destination);
if (process.platform !== 'win32') await chmod(destination, 0o755);

const browserInstall = spawnSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], {
  env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browserPath },
  stdio: 'inherit'
});
if (browserInstall.error) throw browserInstall.error;
if (browserInstall.status !== 0) throw new Error('Playwright Chromium installation failed.');

process.stdout.write(`Prepared Node.js ${process.versions.node} and Chromium under ${runtimeDir}\n`);
