#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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

const localHelp = () => {
  process.stdout.write(`Maxer CLI

Usage:
  maxer [--json] [--url URL] <command>

Core:
  help [topic]             Show command help
  status                   Show local server and authentication status
  server status            Check the local Maxer runtime
  server start             Run the local server and scheduler until Ctrl+C
  auth setup|login|logout|status
  config show|set-url URL
  resources                List API resource groups
  routes [search]          List every discovered API endpoint
  api routes [search]      List every discovered API endpoint
  api <method> <path>      Call any local Maxer API endpoint
  api <path>               GET an API endpoint
  backup create <file>     Create an encrypted database backup
  backup restore <file>    Restore a verified database backup
  database encryption status|enable|disable
  install-shell            Install a 'maxer' command in your user bin directory
  completion bash|zsh|fish Print shell completion definitions

Resources:
  jobs applications profile sources searches resumes resume-tailorings
  cover-letters accounts career-workspace career-assessments local-ai plugins
  resume-builder cv-studio
  vault analytics notifications coming-up preferences diagnostics data

Examples:
  maxer auth login
  maxer jobs list
  maxer jobs search --data '{"searchQuery":"software developer"}'
  maxer resume-builder designs list
  maxer cv-studio designs list
  maxer resume-tailorings list
  maxer cover-letters list
  maxer resume-builder list
  maxer cv-studio list
  maxer data delete --yes --data @delete-confirmation.json
  maxer data export --output workspace.json
  maxer jobs create --data '{"title":"Developer","employerName":"Example","url":"https://example.com/jobs/1"}'
  maxer searches create --data '{"searchQuery":"software developer"}'
  maxer applications list --json
  maxer api GET /api/diagnostics/client/client
  maxer api PUT /api/profile --data @profile.json --confirm
  maxer api POST /api/resumes --file ./resume.pdf
  maxer api GET /api/data/export --output workspace-export.json
  maxer backup create ./maxer-backup.sqlite
  maxer database encryption status

Global options:
  --json                   Emit machine-readable JSON
  --raw                    Print text responses without JSON formatting
  --url URL                Override the loopback server URL
  --data JSON|@FILE|-      JSON request body (stdin with '-')
  --file PATH              Upload one file (repeatable)
  --field NAME=VALUE       Add a multipart field (repeatable)
  --header NAME=VALUE      Add an Authorization or X-* header
  --file-field NAME        Set multipart file field (repeatable)
  --output PATH            Write the response body to a file
  --yes                    Confirm a destructive operation
  --confirm                Confirm a profile or sensitive change
  --timeout MS             Set request timeout (100–300000 ms)
  --password-stdin         Read an authentication password from stdin

The CLI runs the existing local Maxer runtime headlessly. It does not expose
the server to the network, bypass application review, or weaken database
encryption.\n`);
};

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
