import { createHash } from 'node:crypto';
import { chmod, copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import process from 'node:process';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 26 || (major === 26 && minor < 13)) {
  throw new Error('The desktop server runtime must be Node.js 26.13 or newer.');
}

const targetArgument = process.argv.find((argument) => argument.startsWith('--target='));
const target = targetArgument?.slice('--target='.length) ?? 'host';
if (!['host', 'win32-x64'].includes(target)) {
  throw new Error('Supported desktop runtime targets are host and win32-x64.');
}
const windowsCrossBuild = target === 'win32-x64';
if (windowsCrossBuild && (process.platform !== 'linux' || process.arch !== 'x64')) {
  throw new Error('The win32-x64 cross-build runtime must be prepared on a Linux x64 host.');
}

const runtimeDir = resolve('desktop-runtime');
const destination = resolve(runtimeDir, windowsCrossBuild || process.platform === 'win32' ? 'node.exe' : 'node');
const browserPath = resolve(runtimeDir, 'browsers');
await rm(runtimeDir, { recursive: true, force: true });
await mkdir(dirname(destination), { recursive: true });

if (windowsCrossBuild) {
  const nodeVersion = '26.13.0';
  const nodeUrl = `https://nodejs.org/dist/v${nodeVersion}/win-x64/node.exe`;
  const response = await fetch(nodeUrl);
  if (!response.ok) throw new Error(`Could not download Windows Node.js runtime: HTTP ${response.status}.`);
  const binary = Buffer.from(await response.arrayBuffer());
  const actualHash = createHash('sha256').update(binary).digest('hex');
  const expectedHash = '14319838b3f355e0398c13569a90270bce4fc68f25189f58c59b03dadae0e6d5';
  if (actualHash !== expectedHash) {
    throw new Error('The downloaded Windows Node.js runtime failed SHA-256 verification.');
  }
  await writeFile(destination, binary, { mode: 0o755 });
} else {
  const source = process.env.MAXER_NODE_PATH || process.execPath;
  await copyFile(source, destination);
  if (process.platform !== 'win32') await chmod(destination, 0o755);
}

const browserInstall = spawnSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], {
  env: {
    ...process.env,
    PLAYWRIGHT_BROWSERS_PATH: browserPath,
    ...(windowsCrossBuild ? { PLAYWRIGHT_HOST_PLATFORM_OVERRIDE: 'win64' } : {})
  },
  stdio: 'inherit'
});
if (browserInstall.error) throw browserInstall.error;
if (browserInstall.status !== 0) throw new Error('Playwright Chromium installation failed.');

process.stdout.write(windowsCrossBuild
  ? `Prepared verified Node.js 26.13.0 win-x64 and Chromium for Windows under ${runtimeDir}\\n`
  : `Prepared Node.js ${process.versions.node} and Chromium under ${runtimeDir}\\n`);
