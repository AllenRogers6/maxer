import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiRoot = join(root, 'src', 'routes', 'api');
const output = join(root, 'scripts', 'maxer-cli-routes.json');
const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

function collect(directory, files = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) collect(path, files);
    else if (entry.isFile() && ['+server.ts', '+server.js'].includes(entry.name)) files.push(path);
  }
  return files;
}

const routes = collect(apiRoot).flatMap((file) => {
  const source = readFileSync(file, 'utf8');
  const routePath = '/' + relative(apiRoot, dirname(file)).split(sep).filter(Boolean)
    .map((segment) => /^\[[^\]]+\]$/.test(segment) ? '{' + segment.slice(1, -1) + '}' : segment)
    .join('/');
  const supported = methods.filter((method) => new RegExp('export\\s+(?:const|async\\s+function)\\s+' + method + '\\b').test(source));
  return supported.length ? [{ path: routePath, methods: supported }] : [];
}).toSorted((a, b) => a.path.localeCompare(b.path));

const manifest = JSON.stringify({ routes }, null, 2) + '\n';
if (!existsSync(output) || readFileSync(output, 'utf8') !== manifest) writeFileSync(output, manifest);
process.stdout.write('Generated ' + routes.length + ' API route entries.\n');
