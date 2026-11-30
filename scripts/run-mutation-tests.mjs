import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const projectRoot = process.cwd();
const projectTypeScript = resolve(projectRoot, 'node_modules/typescript');

if (!existsSync(projectTypeScript)) {
  console.error('TypeScript is missing from node_modules. Run npm ci before mutation testing.');
  process.exitCode = 1;
} else {
  const runtimeDirectory = mkdtempSync(join(tmpdir(), 'maxer-stryker-'));

  try {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const install = spawnSync(
      npm,
      [
        'install',
        '--prefix',
        runtimeDirectory,
        '--no-save',
        '--package-lock=false',
        '--no-audit',
        '--no-fund',
        '@stryker-mutator/core@8.6.0'
      ],
      {
        cwd: projectRoot,
        stdio: 'inherit',
        shell: process.platform === 'win32'
      }
    );

    if (install.error) throw install.error;
    if (install.status !== 0) {
      process.exitCode = install.status ?? 1;
    } else {
      const runtimeModules = join(runtimeDirectory, 'node_modules');
      const runtimeTypeScript = join(runtimeModules, 'typescript');

      // Stryker imports TypeScript relative to its own ESM package location.
      // Link the project's pinned compiler into that isolated runtime.
      if (!existsSync(runtimeTypeScript)) {
        symlinkSync(
          projectTypeScript,
          runtimeTypeScript,
          process.platform === 'win32' ? 'junction' : 'dir'
        );
      }

      const stryker = join(
        runtimeModules,
        '.bin',
        process.platform === 'win32' ? 'stryker.cmd' : 'stryker'
      );
      const result = spawnSync(stryker, ['run'], {
        cwd: projectRoot,
        stdio: 'inherit',
        shell: process.platform === 'win32'
      });

      if (result.error) throw result.error;
      process.exitCode = result.status ?? 1;
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    rmSync(runtimeDirectory, { recursive: true, force: true });
  }
}
