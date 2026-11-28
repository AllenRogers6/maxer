import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, relative, resolve } from 'node:path';

const root = process.cwd();
const ignoredDirectories = new Set([
  '.git',
  'node_modules',
  '.svelte-kit',
  'build',
  'dist',
  'coverage',
  '.stryker-tmp',
  'stryker-tmp',
  'release-desktop'
]);
const markdownExtensions = new Set(['.md', '.mdx']);
const markdownFiles = [];

function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) walk(resolve(directory, entry.name));
      continue;
    }
    if (entry.isFile() && markdownExtensions.has(extname(entry.name).toLowerCase())) {
      markdownFiles.push(resolve(directory, entry.name));
    }
  }
}

function preserveLines(value) {
  return value.replace(/[^\n]/g, ' ');
}

function maskCodeAndComments(source) {
  return source
    .replace(/^[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]{0,3}\1[ \t]*$/gm, preserveLines)
    .replace(/<!--(?:[\s\S]*?)-->/g, preserveLines)
    .replace(/(`+)[^\n]*?\1/g, preserveLines);
}

function lineAt(source, offset) {
  return source.slice(0, offset).split('\n').length;
}

function collectLinks(source) {
  const links = [];
  const patterns = [
    /!?\[[^\]]*\]\(\s*(<[^>]+>|(?:\\.|[^)\s])+)(?:\s+["'][^)]*["'])?\s*\)/g,
    /^[ \t]{0,3}\[[^\]]+\]:\s*(<[^>]+>|\S+)/gm,
    /\b(?:href|src)\s*=\s*(["'])(.*?)\1/g
  ];

  for (let patternIndex = 0; patternIndex < patterns.length; patternIndex += 1) {
    for (const match of source.matchAll(patterns[patternIndex])) {
      const raw = patternIndex === 2 ? match[2] : match[1];
      const destination = raw.startsWith('<') && raw.endsWith('>')
        ? raw.slice(1, -1)
        : raw;
      links.push({ destination, line: lineAt(source, match.index ?? 0) });
    }
  }
  return links;
}

function headingAnchors(markdown) {
  const source = maskCodeAndComments(markdown);
  const anchors = new Set();
  const duplicates = new Map();

  for (const match of source.matchAll(/^[ \t]{0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/gm)) {
    let heading = match[1].trim();
    const explicitId = heading.match(/\s*\{#([^}]+)\}\s*$/);
    if (explicitId) {
      anchors.add(explicitId[1]);
      heading = heading.slice(0, explicitId.index).trim();
    }

    heading = heading
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]*>/g, '')
      .replace(/\*\*|__|~~|(`+)/g, '')
      .trim()
      .toLowerCase();

    const slug = heading
      .replace(/[^\p{L}\p{N}_ -]/gu, '')
      .replace(/[\s]+/g, '-')
      .replace(/-+/g, '-');

    const count = duplicates.get(slug) ?? 0;
    duplicates.set(slug, count + 1);
    anchors.add(count === 0 ? slug : slug + '-' + count);
  }

  for (const match of source.matchAll(/\bid\s*=\s*(["'])(.*?)\1/g)) {
    anchors.add(match[2]);
  }
  return anchors;
}

function resolveLocalTarget(sourceFile, destination) {
  let decoded;
  try {
    decoded = decodeURIComponent(destination);
  } catch {
    return { error: 'contains invalid percent encoding' };
  }

  const hashIndex = decoded.indexOf('#');
  const queryIndex = decoded.indexOf('?');
  const pathEnd = [hashIndex, queryIndex].filter((index) => index >= 0).reduce((a, b) => Math.min(a, b), decoded.length);
  const targetPath = decoded.slice(0, pathEnd);
  const fragment = hashIndex >= 0
    ? decoded.slice(hashIndex + 1, queryIndex >= 0 && queryIndex > hashIndex ? queryIndex : undefined)
    : '';

  let target = targetPath
    ? targetPath.startsWith('/')
      ? resolve(root, '.' + targetPath)
      : resolve(dirname(sourceFile), targetPath)
    : sourceFile;

  if (targetPath && !extname(target)) {
    const candidates = [target, target + '.md', target + '.mdx', resolve(target, 'README.md'), resolve(target, 'index.md')];
    target = candidates.find((candidate) => {
      try { return statSync(candidate).isFile(); } catch { return false; }
    }) ?? target;
  } else if (targetPath) {
    let targetInfo;
    try { targetInfo = statSync(target); } catch { targetInfo = null; }
    if (targetInfo?.isDirectory()) {
      target = [resolve(target, 'README.md'), resolve(target, 'index.md')]
        .find((candidate) => {
          try { return statSync(candidate).isFile(); } catch { return false; }
        }) ?? target;
    }
  }

  return { target, fragment };
}

walk(root);
markdownFiles.sort();

const documents = new Map(markdownFiles.map((file) => [file, readFileSync(file, 'utf8')]));
const errors = [];

for (const sourceFile of markdownFiles) {
  const original = documents.get(sourceFile);
  const visible = maskCodeAndComments(original);

  for (const link of collectLinks(visible)) {
    const destination = link.destination.trim();
    if (!destination || destination.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(destination)) continue;

    const resolved = resolveLocalTarget(sourceFile, destination);
    if (resolved.error) {
      errors.push(relative(root, sourceFile) + ':' + link.line + ' ' + destination + ' (' + resolved.error + ')');
      continue;
    }

    let targetInfo;
    try { targetInfo = statSync(resolved.target); } catch { targetInfo = null; }
    if (!targetInfo || (!targetInfo.isFile() && !targetInfo.isDirectory())) {
      errors.push(relative(root, sourceFile) + ':' + link.line + ' ' + destination + ' (target does not exist)');
      continue;
    }

    if (targetInfo.isFile() && resolved.fragment && markdownExtensions.has(extname(resolved.target).toLowerCase())) {
      const targetText = documents.get(resolved.target) ?? readFileSync(resolved.target, 'utf8');
      const anchors = headingAnchors(targetText);
      if (!anchors.has(resolved.fragment)) {
        errors.push(relative(root, sourceFile) + ':' + link.line + ' ' + destination + ' (heading anchor not found)');
      }
    }
  }
}

if (errors.length > 0) {
  process.stderr.write('Broken local documentation links:\n' + errors.map((error) => '- ' + error).join('\n') + '\n');
  process.exitCode = 1;
} else {
  process.stdout.write('Checked ' + markdownFiles.length + ' Markdown files; all local links and heading anchors resolve.\n');
}
