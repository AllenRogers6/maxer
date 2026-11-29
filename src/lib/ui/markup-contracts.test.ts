import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sourceRoot = fileURLToPath(new URL('../../', import.meta.url));

function collectSvelteFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectSvelteFiles(path);
    return entry.isFile() && path.endsWith('.svelte') ? [path] : [];
  });
}

function readOpeningTag(source: string, start: number): string {
  let braceDepth = 0;
  let quote = '';
  let escaped = false;

  for (let index = start; index < source.length; index += 1) {
    const character = source[index]!;

    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (character === '\\') {
        escaped = true;
      } else if (character === quote) {
        quote = '';
      }
      continue;
    }

    if (character === '"' || character === "'" || character === '`') {
      quote = character;
    } else if (character === '{') {
      braceDepth += 1;
    } else if (character === '}' && braceDepth > 0) {
      braceDepth -= 1;
    } else if (character === '>' && braceDepth === 0) {
      return source.slice(start, index + 1);
    }
  }

  return source.slice(start);
}

function findButtonsWithoutExplicitType(source: string): string[] {
  const missing: string[] = [];
  const openingTag = /<button\b/g;
  let match: RegExpExecArray | null;

  while ((match = openingTag.exec(source))) {
    const tag = readOpeningTag(source, match.index);
    if (!/(?:^|\s)type\s*=|\{\s*type\s*\}/.test(tag)) missing.push(tag);
    openingTag.lastIndex = match.index + tag.length;
  }

  return missing;
}


function collectOpeningTags(source: string, name: string): string[] {
  const tags: string[] = [];
  const openingTag = new RegExp('<' + name + '\\b', 'g');
  let match: RegExpExecArray | null;

  while ((match = openingTag.exec(source))) {
    const tag = readOpeningTag(source, match.index);
    tags.push(tag);
    openingTag.lastIndex = match.index + tag.length;
  }

  return tags;
}

describe('Svelte component markup contracts', () => {
  it('requires an explicit button type to prevent accidental form submission', () => {
    const violations = collectSvelteFiles(sourceRoot).flatMap((path) => {
      const source = readFileSync(path, 'utf8');
      return findButtonsWithoutExplicitType(source).map((tag) => ({
        file: path.slice(sourceRoot.length),
        tag
      }));
    });

    expect(violations).toEqual([]);
  });

  it('requires opener protection on links that open a new tab', () => {
    const violations = collectSvelteFiles(sourceRoot).flatMap((path) => {
      const source = readFileSync(path, 'utf8');
      return collectOpeningTags(source, 'a')
        .filter((tag) => /\\btarget\\s*=\\s*["']_blank["']/.test(tag) &&
          !/\\brel\\s*=\\s*["'][^"']*(?:noopener|noreferrer)[^"']*["']/.test(tag))
        .map((tag) => ({ file: path.slice(sourceRoot.length), tag }));
    });

    expect(violations).toEqual([]);
  });

  it('requires alternative text on rendered images', () => {
    const violations = collectSvelteFiles(sourceRoot).flatMap((path) => {
      const source = readFileSync(path, 'utf8');
      return collectOpeningTags(source, 'img')
        .filter((tag) => !/\\balt\\s*=/.test(tag))
        .map((tag) => ({ file: path.slice(sourceRoot.length), tag }));
    });

    expect(violations).toEqual([]);
  });
});
