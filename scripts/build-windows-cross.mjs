import { mkdirSync, readdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import process from 'node:process';

if (process.platform !== 'linux' || process.arch !== 'x64') {
  throw new Error('The Windows x64 Docker build must be run from a Linux x64 host.');
}
if (typeof process.getuid !== 'function' || typeof process.getgid !== 'function') {
  throw new Error('Could not determine the host user for Docker file ownership.');
}

const root = process.cwd();
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status ?? 'unknown'}.`);
};

run('npm', ['run', 'build']);
run('npm', ['run', 'desktop:bundle-worker']);
run(process.execPath, ['scripts/prepare-desktop-runtime.mjs', '--target=win32-x64']);

const cacheRoot = join(homedir(), '.cache', 'maxer-release');
const electronCache = join(cacheRoot, 'electron');
const builderCache = join(cacheRoot, 'electron-builder');
for (const directory of [electronCache, builderCache]) mkdirSync(directory, { recursive: true });

const projectMount = `type=bind,source=${root},target=/project`;
run('docker', [
  'run', '--rm',
  '--user', `${process.getuid()}:${process.getgid()}`,
  '--env', 'HOME=/tmp/maxer-builder-home',
  '--env', 'WINEPREFIX=/tmp/maxer-builder-wine',
  '--env', 'ELECTRON_CACHE=/tmp/electron-cache',
  '--env', 'ELECTRON_BUILDER_CACHE=/tmp/electron-builder-cache',
  '--mount', projectMount,
  '--mount', `type=bind,source=${electronCache},target=/tmp/electron-cache`,
  '--mount', `type=bind,source=${builderCache},target=/tmp/electron-builder-cache`,
  '--workdir', '/project',
  'electronuserland/builder:22-wine-10.26',
  'bash', '-lc',
  'mkdir -p "$HOME" "$WINEPREFIX" && npx --yes electron-builder@26.18.1 --config desktop/electron-builder.yml --win nsis --x64'
]);

const outputDir = resolve('release-desktop');
const installers = readdirSync(outputDir).filter((name) => name.toLowerCase().endsWith('.exe'));
if (installers.length === 0 || !existsSync(join(outputDir, 'win-unpacked', 'Maxer.exe'))) {
  throw new Error('electron-builder completed without producing the Windows x64 installer and unpacked executable.');
}
process.stdout.write(`Windows x64 installer built: ${installers.join(', ')}\n`);
