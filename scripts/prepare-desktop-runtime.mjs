import { createHash } from 'node:crypto';
import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import process from 'node:process';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 26 || (major === 26 && minor < 13)) {
  throw new Error('The desktop server runtime must be Node.js 26.13 or newer.');
}

const targets = {
  host: null,
  'win32-x64': {
    kind: 'binary',
    url: 'https://nodejs.org/dist/v26.13.0/win-x64/node.exe',
    sha256: '14319838b3f355e0398c13569a90270bce4fc68f25189f58c59b03dadae0e6d5',
    runtimeFile: 'node.exe',
    playwrightPlatform: 'win64'
  },
  'darwin-arm64': {
    kind: 'archive',
    url: 'https://nodejs.org/dist/v26.13.0/node-v26.13.0-darwin-arm64.tar.gz',
    sha256: 'd38bd5e5a2ddce6bbb5ce45e46e208337da4d51fffe611e567fd32073d6439f6',
    archiveRoot: 'node-v26.13.0-darwin-arm64',
    runtimeFile: 'node',
    playwrightPlatform: 'mac26-arm64'
  },
  'darwin-x64': {
    kind: 'archive',
    url: 'https://nodejs.org/dist/v26.13.0/node-v26.13.0-darwin-x64.tar.gz',
    sha256: '525c9b29bb0263d687de60a4cec0e2a6db876a8eb032369e5795eca71e7c358e',
    archiveRoot: 'node-v26.13.0-darwin-x64',
    runtimeFile: 'node',
    playwrightPlatform: 'mac26'
  }
};

const targetArgument = process.argv.find((argument) => argument.startsWith('--target='));
const target = targetArgument?.slice('--target='.length) ?? 'host';
if (!(target in targets)) {
  throw new Error('Supported desktop runtime targets are host, win32-x64, darwin-arm64, and darwin-x64.');
}
const targetConfig = targets[target];
if (targetConfig && (process.platform !== 'linux' || process.arch !== 'x64')) {
  throw new Error('Cross-target runtimes must be prepared on a Linux x64 host.');
}

const runtimeDir = resolve('desktop-runtime');
const destination = resolve(runtimeDir, targetConfig?.runtimeFile ?? (process.platform === 'win32' ? 'node.exe' : 'node'));
const browserPath = resolve(runtimeDir, 'browsers');
await rm(runtimeDir, { recursive: true, force: true });
await mkdir(dirname(destination), { recursive: true });

if (!targetConfig) {
  const source = process.env.MAXER_NODE_PATH || process.execPath;
  await copyFile(source, destination);
  if (process.platform !== 'win32') await chmod(destination, 0o755);
} else {
  const response = await fetch(targetConfig.url);
  if (!response.ok) throw new Error(`Could not download target Node.js runtime: HTTP ${response.status}.`);
  const binary = Buffer.from(await response.arrayBuffer());
  const actualHash = createHash('sha256').update(binary).digest('hex');
  if (actualHash !== targetConfig.sha256) {
    throw new Error('The downloaded target Node.js runtime failed SHA-256 verification.');
  }

  if (targetConfig.kind === 'binary') {
    await writeFile(destination, binary, { mode: 0o755 });
  } else {
    const temporaryDirectory = await mkdtemp(join(tmpdir(), 'maxer-node-runtime-'));
    const archivePath = join(temporaryDirectory, 'node-runtime.tar.gz');
    await writeFile(archivePath, binary);
    const extraction = spawnSync('tar', [
      '-xzf', archivePath,
      '-C', temporaryDirectory,
      '--strip-components=2',
      `${targetConfig.archiveRoot}/bin/node`
    ], { stdio: 'inherit' });
    if (extraction.error) throw extraction.error;
    if (extraction.status !== 0) throw new Error('Could not extract the target macOS Node.js runtime.');
    await copyFile(join(temporaryDirectory, 'node'), destination);
    await chmod(destination, 0o755);
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

const browserInstall = spawnSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], {
  env: {
    ...process.env,
    PLAYWRIGHT_BROWSERS_PATH: browserPath,
    ...(targetConfig ? { PLAYWRIGHT_HOST_PLATFORM_OVERRIDE: targetConfig.playwrightPlatform } : {})
  },
  stdio: 'inherit'
});
if (browserInstall.error) throw browserInstall.error;
if (browserInstall.status !== 0) throw new Error('Playwright Chromium installation failed.');

process.stdout.write(targetConfig
  ? `Prepared verified Node.js 26.13.0 and Chromium for ${target} under ${runtimeDir}\\n`
  : `Prepared Node.js ${process.versions.node} and Chromium under ${runtimeDir}\\n`);
