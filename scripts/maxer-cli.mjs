#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HELP } from './maxer-cli-core.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const electronVersion = '45.3.4';

if (existsSync(join(root, 'src', 'routes', 'api'))) {
  const generated = spawnSync(process.execPath, [join(root, 'scripts', 'generate-maxer-cli-routes.mjs')], {
    cwd: root,
    encoding: 'utf8',
    stdio: 'ignore'
  });
  if (generated.status !== 0) {
    process.stderr.write('Unable to generate the CLI API route catalog.\n');
    process.exit(1);
  }
}

const localHelp = () => process.stdout.write(HELP);

if (args.length === 0 || args[0] === 'help' || args.includes('--help') || args.includes('-h')) {
  localHelp();
  process.exit(0);
}
if (args[0] === 'version' || args.includes('--version') || args.includes('-v')) {
  process.stdout.write('Maxer CLI 0.1.0\n');
  process.exit(0);
}

const env = {
  ...process.env,
  MAXER_NODE_PATH: process.env.MAXER_NODE_PATH || process.execPath
};
delete env.ELECTRON_RUN_AS_NODE;

const packagedExecutable = process.env.MAXER_ELECTRON_EXECUTABLE;
const electronBinary = process.env.MAXER_ELECTRON_BIN;
let command;
let commandArgs;

if (packagedExecutable) {
  command = packagedExecutable;
  commandArgs = ['--maxer-cli', ...args];
} else if (electronBinary) {
  command = electronBinary;
  commandArgs = [root, '--maxer-cli', ...args];
} else {
  command = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  commandArgs = ['exec', '--yes', '--package=electron@' + electronVersion, '--', 'electron', root, '--maxer-cli', ...args];
}

const child = spawn(command, commandArgs, {
  cwd: process.cwd(),
  env,
  stdio: 'inherit',
  windowsHide: true,
  shell: process.platform === 'win32' && command.endsWith('.cmd')
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    if (child.exitCode === null) child.kill(signal);
  });
}

child.once('error', (error) => {
  process.stderr.write('Unable to launch the headless Maxer runtime: ' + error.message + '\n');
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
