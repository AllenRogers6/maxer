import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MAX_UNTESTED_API_OPERATIONS = 135;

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

function routeOperations(testPath: string, requireInvocation: boolean): string[] {
  const source = readFileSync(testPath, 'utf8');
  const operations: string[] = [];
  const pattern = /\bimport\s*\{([\s\S]*?)\}\s*from\s*['"]([^'"]*\+server\.js)['"]/g;
  for (const match of source.matchAll(pattern)) {
    const namedImports = match[1];
    const specifier = match[2];
    if (!namedImports || !specifier) continue;
    const routePath = resolve(dirname(testPath), specifier.replace(/\.js$/, '.ts'));

    for (const rawImport of namedImports.split(',')) {
      const imported = rawImport.trim().match(/^(GET|POST|PUT|PATCH|DELETE|OPTIONS)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
      if (!imported) continue;
      const method = imported[1];
      if (!method) continue;
      const localName = imported[2] ?? method;
      const escapedName = localName.replaceAll('$', '\\$');
      const invoked = new RegExp('\\b' + escapedName + '\\s*\\(').test(source);
      if (!requireInvocation || invoked) operations.push(routePath + '#' + method);
    }
  }
  return operations;
}

function exportedRouteMethods(routePath: string): string[] {
  const source = readFileSync(routePath, 'utf8');
  return [...source.matchAll(/\bexport\s+const\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS)\b/g)]
    .map((match) => match[1] ?? '');
}

describe('API route test inventory', () => {
  const apiRoot = resolve(process.cwd(), 'src/routes/api');
  const routeModules = walk(apiRoot).filter((path) => path.split(/[\\/]/).at(-1) === '+server.ts');
  const testFiles = walk(apiRoot).filter((path) => path.endsWith('.test.ts') || path.endsWith('.spec.ts'));

  it('requires every API route handler module to be imported by a route-level test', () => {
    const testedModules = new Set(testFiles.flatMap(importedRouteModules));
    const uncovered = routeModules.filter((path) => !testedModules.has(path))
      .map((path) => path.slice(apiRoot.length + 1))
      .sort();

    expect(uncovered, 'Every +server.ts module needs a direct API test import.').toEqual([]);
  });

  it('requires every imported HTTP method to be invoked by its route-level test', () => {
    const importedOperations = testFiles.flatMap((path) => routeOperations(path, false));
    const invokedOperations = new Set(testFiles.flatMap((path) => routeOperations(path, true)));
    const uninvoked = importedOperations.filter((operation) => !invokedOperations.has(operation));

    expect(
      uninvoked,
      'An imported API handler is not covered until a route-level test invokes it.'
    ).toEqual([]);
  });

  it('does not allow the uncovered API method inventory to grow', () => {
    const coveredOperations = new Set(testFiles.flatMap((path) => routeOperations(path, true)));
    const uncovered = routeModules.flatMap((path) =>
      exportedRouteMethods(path)
        .filter((method) => !coveredOperations.has(path + '#' + method))
        .map((method) => path.slice(apiRoot.length + 1) + ' [' + method + ']')
    ).sort();

    expect(
      uncovered.length,
      'Add a route-level invocation test for every new API method; current uncovered inventory: ' +
        uncovered.join(', ')
    ).toBeLessThanOrEqual(MAX_UNTESTED_API_OPERATIONS);
  });
});
);
      const invoked = new RegExp('\\b' + escapedName + '\\s*\\(').test(source);
      if (!requireInvocation || invoked) operations.push(routePath + '#' + method);
    }
  }
  return operations;
}

function exportedRouteMethods(routePath: string): string[] {
  const source = readFileSync(routePath, 'utf8');
  return [...source.matchAll(/\bexport\s+const\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS)\b/g)]
    .map((match) => match[1] ?? '');
}

describe('API route test inventory', () => {
  const apiRoot = resolve(process.cwd(), 'src/routes/api');
  const routeModules = walk(apiRoot).filter((path) => path.split(/[\\/]/).at(-1) === '+server.ts');
  const testFiles = walk(apiRoot).filter((path) => path.endsWith('.test.ts') || path.endsWith('.spec.ts'));

  it('requires every API route handler module to be imported by a route-level test', () => {
    const testedModules = new Set(testFiles.flatMap(importedRouteModules));
    const uncovered = routeModules.filter((path) => !testedModules.has(path))
      .map((path) => path.slice(apiRoot.length + 1))
      .sort();

    expect(uncovered, 'Every +server.ts module needs a direct API test import.').toEqual([]);
  });

  it('requires every imported HTTP method to be invoked by its route-level test', () => {
    const importedOperations = testFiles.flatMap((path) => routeOperations(path, false));
    const invokedOperations = new Set(testFiles.flatMap((path) => routeOperations(path, true)));
    const uninvoked = importedOperations.filter((operation) => !invokedOperations.has(operation));

    expect(
      uninvoked,
      'An imported API handler is not covered until a route-level test invokes it.'
    ).toEqual([]);
  });

  it('does not allow the uncovered API method inventory to grow', () => {
    const coveredOperations = new Set(testFiles.flatMap((path) => routeOperations(path, true)));
    const uncovered = routeModules.flatMap((path) =>
      exportedRouteMethods(path)
        .filter((method) => !coveredOperations.has(path + '#' + method))
        .map((method) => path.slice(apiRoot.length + 1) + ' [' + method + ']')
    ).sort();

    expect(
      uncovered.length,
      'Add a route-level invocation test for every new API method; current uncovered inventory: ' +
        uncovered.join(', ')
    ).toBeLessThanOrEqual(MAX_UNTESTED_API_OPERATIONS);
  });
});
