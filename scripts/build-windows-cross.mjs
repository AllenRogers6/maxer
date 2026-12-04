import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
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
for (const font of ['MaterialSymbolsRounded.woff2', 'MaterialSymbolsOutlined.woff2', 'MaterialSymbolsSharp.woff2']) {
  if (!existsSync(join(root, 'build', 'client', 'fonts', 'generated', font))) {
    throw new Error('The Windows Electron package is missing its bundled Material Symbols font: ' + font);
  }
}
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

const electronAppDir = join(outputDir, 'win-unpacked');
const executablePath = join(electronAppDir, 'Maxer.exe');
const appArchivePath = join(electronAppDir, 'resources', 'app.asar');
const embeddedNodePath = join(electronAppDir, 'resources', 'runtime', 'node.exe');
const unpackedAppDir = join(electronAppDir, 'resources', 'app.asar.unpacked');
const requiredRuntimeFiles = [
  'scripts/desktop.mjs',
  'scripts/start.mjs',
  'worker.mjs',
  'build/index.js',
  'build/client/fonts/generated/MaterialSymbolsRounded.woff2',
  'build/client/fonts/generated/MaterialSymbolsOutlined.woff2',
  'build/client/fonts/generated/MaterialSymbolsSharp.woff2'
];
if (!existsSync(executablePath) || !existsSync(appArchivePath) || !existsSync(embeddedNodePath)) {
  throw new Error('The Windows portable archive requires Maxer.exe, resources/app.asar, and the embedded Node runtime.');
}
for (const file of requiredRuntimeFiles) {
  if (!existsSync(join(unpackedAppDir, file))) {
    throw new Error('The Windows portable Electron application is missing a required runtime file: ' + file);
  }
}

writeFileSync(join(electronAppDir, 'Start-Maxer.cmd'), [
  '@echo off',
  'setlocal',
  'cd /d "%~dp0"',
  'if not exist "%~dp0Maxer.exe" (',
  '  echo Maxer.exe was not found. Extract the complete archive before launching.',
  '  pause',
  '  exit /b 1',
  ')',
  'start "" "%~dp0Maxer.exe"',
  ''
].join('\r\n'), 'utf8');
writeFileSync(join(electronAppDir, 'README.txt'), [
  'MAXER FOR WINDOWS — PORTABLE ELECTRON BUILD',
  '',
  'Launch Maxer.exe directly, or double-click Start-Maxer.cmd.',
  'Keep the complete extracted folder together; do not move Maxer.exe out of it.',
  'The Electron application and embedded Node runtime are included.',
  '',
  'This build is unsigned. Windows SmartScreen may show an unknown-publisher warning.',
  'Verify the ZIP against the SHA-256 checksum distributed with the release.',
  '',
  'Workspace data is stored in %LOCALAPPDATA%\\Maxer.',
  ''
].join('\r\n'), 'utf8');

const archivePath = join(outputDir, 'maxer-windows-x64.zip');
const checksumPath = join(outputDir, 'SHA256SUMS-windows-portable');
const zipScript = [
  'import hashlib, pathlib, sys, zipfile',
  'root = pathlib.Path(sys.argv[1])',
  'archive = pathlib.Path(sys.argv[2])',
  'with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=1) as output:',
  '    for item in sorted(root.rglob("*")):',
  '        if item.is_file() and not item.is_symlink():',
  '            output.write(item, item.relative_to(root).as_posix())',
  'digest = hashlib.sha256()',
  'with archive.open("rb") as source:',
  '    for chunk in iter(lambda: source.read(1024 * 1024), b""):',
  '        digest.update(chunk)',
  'pathlib.Path(sys.argv[3]).write_text(digest.hexdigest() + "  " + archive.name + "\\n", encoding="utf-8")'
].join('\n');
run('python3', ['-c', zipScript, electronAppDir, archivePath, checksumPath]);
if (!existsSync(archivePath) || !existsSync(checksumPath)) {
  throw new Error('Windows x64 Electron archive or checksum manifest was not generated.');
}
process.stdout.write('Windows x64 Electron portable archive built: maxer-windows-x64.zip\n');
process.stdout.write('Windows x64 portable checksum manifest written.\n');