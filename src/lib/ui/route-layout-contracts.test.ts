import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const routeRoot = fileURLToPath(new URL('../../routes', import.meta.url));

function collectPageFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectPageFiles(path);
    return entry.isFile() && entry.name === '+page.svelte' ? [path] : [];
  });
}

describe('route layout contracts', () => {
  const pages = collectPageFiles(routeRoot);

  it('gives every route a semantic main region', () => {
    const missingMain = pages.filter((path) => !/<main\b/.test(readFileSync(path, 'utf8')));
    expect(missingMain.map((path) => path.slice(routeRoot.length))).toEqual([]);
  });

  it('gives every route a shared PageHeader or an explicit h1', () => {
    const missingHeading = pages.filter((path) => {
      const source = readFileSync(path, 'utf8');
      return !/<PageHeader\b/.test(source) && !/<h1\b/.test(source);
    });
    expect(missingHeading.map((path) => path.slice(routeRoot.length))).toEqual([]);
  });

  it('sets a route-specific document title for every page', () => {
    const missingTitle = pages.filter((path) => {
      const source = readFileSync(path, 'utf8');
      return !/<svelte:head>[\\s\\S]*?<title(?:\\s[^>]*)?>[\\s\\S]*?<\\/title>[\\s\\S]*?<\\/svelte:head>/.test(source);
    });
    expect(missingTitle.map((path) => path.slice(routeRoot.length))).toEqual([]);
  });
});
