import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return walk(path);
    return entry.isFile() ? [path] : [];
  });
}

function importedRouteModules(testPath: string): string[] {
  const source = readFileSync(testPath, 'utf8');
  const imports: string[] = [];
  const pattern = /\bfrom\s+['"]([^'"]*\+server\.js)['"]/g;
  for (const match of source.matchAll(pattern)) {
    const specifier = match[1];
    if (!specifier) continue;
    imports.push(resolve(dirname(testPath), specifier.replace(/\.js$/, '.ts')));
  }
  return imports;
}

describe('API route test inventory', () => {
  it('requires every API route handler module to be imported by a route-level test', () => {
    const apiRoot = resolve(process.cwd(), 'src/routes/api');
    const routeModules = walk(apiRoot).filter((path) => path.split(/[\\/]/).at(-1) === '+server.ts');
    const testFiles = walk(apiRoot).filter((path) => path.endsWith('.test.ts') || path.endsWith('.spec.ts'));
    const testedModules = new Set(testFiles.flatMap(importedRouteModules));
    const uncovered = routeModules.filter((path) => !testedModules.has(path))
      .map((path) => path.slice(apiRoot.length + 1))
      .sort();

    expect(uncovered, 'Every +server.ts module needs a direct API test import.').toEqual([]);
  });
});
