import { cpSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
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
const run = (command, args, cwd = root) => {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + ' exited with status ' + (result.status ?? 'unknown') + '.');
};

run('npm', ['run', 'build']);
run('npm', ['run', 'desktop:bundle-worker']);
run(process.execPath, ['scripts/prepare-desktop-runtime.mjs', '--target=win32-x64']);

const cacheRoot = join(homedir(), '.cache', 'maxer-release');
const electronCache = join(cacheRoot, 'electron');
const builderCache = join(cacheRoot, 'electron-builder');
for (const directory of [electronCache, builderCache]) mkdirSync(directory, { recursive: true });

const projectMount = 'type=bind,source=' + root + ',target=/project';
run('docker', [
  'run', '--rm',
  '--user', String(process.getuid()) + ':' + String(process.getgid()),
  '--env', 'HOME=/tmp/maxer-builder-home',
  '--env', 'WINEPREFIX=/tmp/maxer-builder-wine',
  '--env', 'ELECTRON_CACHE=/tmp/electron-cache',
  '--env', 'ELECTRON_BUILDER_CACHE=/tmp/electron-builder-cache',
  '--mount', projectMount,
  '--mount', 'type=bind,source=' + electronCache + ',target=/tmp/electron-cache',
  '--mount', 'type=bind,source=' + builderCache + ',target=/tmp/electron-builder-cache',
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
process.stdout.write('Windows x64 installer built: ' + installers.join(', ') + '\n');

const stagingRoot = mkdtempSync(join(outputDir, '.windows-portable-cross-'));
try {
  const productionDependencies = join(stagingRoot, 'production-dependencies');
  const bundleDir = join(stagingRoot, 'bundle');
  mkdirSync(productionDependencies, { recursive: true });
  mkdirSync(bundleDir, { recursive: true });
  copyFileSync(join(root, 'package.json'), join(productionDependencies, 'package.json'));
  copyFileSync(join(root, 'package-lock.json'), join(productionDependencies, 'package-lock.json'));
  run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], productionDependencies);

  for (const directory of ['build', 'src/lib', 'drizzle']) {
    cpSync(join(root, directory), join(bundleDir, directory), { recursive: true });
  }
  cpSync(join(productionDependencies, 'node_modules'), join(bundleDir, 'node_modules'), { recursive: true });
  cpSync(join(root, 'desktop-runtime'), join(bundleDir, 'runtime'), { recursive: true });
  copyFileSync(join(root, 'package.json'), join(bundleDir, 'package.json'));
  copyFileSync(join(root, 'worker.mjs'), join(bundleDir, 'worker.mjs'));
  copyFileSync(join(root, 'release', 'README.txt'), join(bundleDir, 'README.txt'));
  copyFileSync(join(root, 'release', 'Start-Maxer.cmd'), join(bundleDir, 'Start-Maxer.cmd'));

  const scriptsDir = join(bundleDir, 'scripts');
  mkdirSync(scriptsDir, { recursive: true });
  for (const file of [
    'start.mjs',
    'desktop.mjs',
    'database-key.mjs',
    'backup-restore-utils.mjs',
    'backup.mjs',
    'restore.mjs'
  ]) {
    copyFileSync(join(root, 'scripts', file), join(scriptsDir, file));
  }

  const archivePath = join(outputDir, 'maxer-windows-x64.zip');
  const checksumPath = join(outputDir, 'SHA256SUMS-windows-portable');
  const zipScript = [
    'import hashlib, pathlib, sys, zipfile',
    'root = pathlib.Path(sys.argv[1])',
    'archive = pathlib.Path(sys.argv[2])',
    'with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as output:',
    '    for item in sorted(root.rglob("*")):',
    '        if item.is_file():',
    '            output.write(item, item.relative_to(root).as_posix())',
    'digest = hashlib.sha256()',
    'with archive.open("rb") as source:',
    '    for chunk in iter(lambda: source.read(1024 * 1024), b""):',
    '        digest.update(chunk)',
    'pathlib.Path(sys.argv[3]).write_text(digest.hexdigest() + "  " + archive.name + "\\n", encoding="utf-8")'
  ].join('\n');
  run('python3', ['-c', zipScript, bundleDir, archivePath, checksumPath]);
  if (!existsSync(archivePath) || !existsSync(checksumPath)) {
    throw new Error('Windows x64 portable archive or checksum manifest was not generated.');
  }
  process.stdout.write('Windows x64 portable archive built: maxer-windows-x64.zip\n');
  process.stdout.write('Windows x64 portable checksum manifest written.\n');
} finally {
  rmSync(stagingRoot, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
