import { chmod, copyFile, mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 26 || (major === 26 && minor < 13)) {
  throw new Error('The desktop server runtime must be Node.js 26.13 or newer.');
}

const source = process.env.MAXER_NODE_PATH || process.execPath;
const destination = resolve('desktop-runtime', process.platform === 'win32' ? 'node.exe' : 'node');
await mkdir(dirname(destination), { recursive: true });
await rm(destination, { force: true });
await copyFile(source, destination);
if (process.platform !== 'win32') await chmod(destination, 0o755);
process.stdout.write(`Prepared Node.js ${process.versions.node} runtime at ${destination}\n`);
