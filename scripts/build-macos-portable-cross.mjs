import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, cp, copyFile, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import process from 'node:process';

if (process.platform !== 'linux' || process.arch !== 'x64') {
  throw new Error('The macOS portable cross-build must be run from a Linux x64 host.');
}
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 26 || (major === 26 && minor < 13)) {
  throw new Error('The portable release build requires Node.js 26.13 or newer.');
}

const root = process.cwd();
const outputDir = resolve('release-desktop');
const targets = [
  { id: 'darwin-arm64', archive: 'maxer-macos-arm64.tar.gz' },
  { id: 'darwin-x64', archive: 'maxer-macos-x64.tar.gz' }
];
const run = (command, args, cwd = root) => {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status ?? 'unknown'}.`);
};
const sha256 = async (path) => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
};

run('npm', ['run', 'build']);
run('npm', ['run', 'desktop:bundle-worker']);
await mkdir(outputDir, { recursive: true });
const stagingRoot = await mkdtemp(join(outputDir, '.macos-portable-cross-'));
const productionDependencies = join(stagingRoot, 'production-dependencies');
const checksums = [];

try {
  await mkdir(productionDependencies, { recursive: true });
  await copyFile(join(root, 'package.json'), join(productionDependencies, 'package.json'));
  await copyFile(join(root, 'package-lock.json'), join(productionDependencies, 'package-lock.json'));
  run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], productionDependencies);

  for (const target of targets) {
    run(process.execPath, ['scripts/prepare-desktop-runtime.mjs', `--target=${target.id}`]);
    const bundleDir = join(stagingRoot, target.id);
    await mkdir(bundleDir, { recursive: true });
    await cp(join(root, 'build'), join(bundleDir, 'build'), { recursive: true });
    await cp(join(root, 'src', 'lib'), join(bundleDir, 'src', 'lib'), { recursive: true });
    await cp(join(productionDependencies, 'node_modules'), join(bundleDir, 'node_modules'), { recursive: true });
    await copyFile(join(root, 'package.json'), join(bundleDir, 'package.json'));
    await copyFile(join(root, 'worker.mjs'), join(bundleDir, 'worker.mjs'));
    await cp(join(root, 'desktop-runtime'), join(bundleDir, 'runtime'), { recursive: true });
    await cp(join(root, 'drizzle'), join(bundleDir, 'drizzle'), { recursive: true });
    await copyFile(join(root, 'release', 'README.txt'), join(bundleDir, 'README.txt'));
    await copyFile(join(root, 'release', 'start-maxer.sh'), join(bundleDir, 'start-maxer.sh'));
    await copyFile(join(root, 'release', 'Start-Maxer.command'), join(bundleDir, 'Start-Maxer.command'));

    const scriptFiles = ['start.mjs', 'desktop.mjs', 'database-key.mjs', 'backup.mjs', 'restore.mjs'];
    await mkdir(join(bundleDir, 'scripts'), { recursive: true });
    for (const file of scriptFiles) {
      await copyFile(join(root, 'scripts', file), join(bundleDir, 'scripts', file));
    }
    await chmod(join(bundleDir, 'runtime', 'node'), 0o755);
    await chmod(join(bundleDir, 'start-maxer.sh'), 0o755);
    await chmod(join(bundleDir, 'Start-Maxer.command'), 0o755);

    const archivePath = join(outputDir, target.archive);
    await rm(archivePath, { force: true });
    run('tar', ['-czf', archivePath, '-C', bundleDir, '.']);
    const digest = await sha256(archivePath);
    checksums.push(`${digest}  ${target.archive}`);
    process.stdout.write(`Built ${target.archive} (${(await readdir(bundleDir)).length} top-level entries).\\n`);
  }

  const checksumPath = join(outputDir, 'SHA256SUMS-macos-portable');
  await copyFile(join(root, 'package.json'), join(stagingRoot, 'package.json.snapshot'));
  await import('node:fs/promises').then(({ writeFile }) =>
    writeFile(checksumPath, checksums.join('\\n') + '\\n', 'utf8')
  );
  process.stdout.write('macOS portable SHA-256 manifest written.\\n');
} finally {
  await rm(stagingRoot, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
