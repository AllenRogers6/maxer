import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = join(root, 'static', 'fonts', '.source');
const outputDir = join(root, 'static', 'fonts', 'generated');
const sources = [
  {
    name: 'NotoSansCJKjp-VF.ttf',
    url: 'https://raw.githubusercontent.com/notofonts/noto-cjk/523d033d6cb47f4a80c58a35753646f5c3608a78/Sans/Variable/TTF/NotoSansCJKjp-VF.ttf',
    gitBlobSha: '1196f022592989cd6a66cac06cddf81043bd53ba'
  },
  {
    name: 'NotoEmoji-VF.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/beac00e60be3fc036dcac3f79923dc9445c14547/ofl/notoemoji/NotoEmoji%5Bwght%5D.ttf',
    gitBlobSha: 'c2c26ab612a88a8610ff9cfbb89299bf2aea6c7a'
  }
];
const outputs = ['NotoSansCJK-Regular.ttf', 'NotoEmoji-Regular.ttf'];

async function isUsable(path) {
  try { return (await stat(path)).size > 100_000; }
  catch { return false; }
}

async function download(source) {
  const path = join(sourceDir, source.name);
  if (await isUsable(path)) {
    const existing = await readFile(path);
    if (gitBlobSha(existing) === source.gitBlobSha) return path;
  }
  const response = await fetch(source.url, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok) throw new Error('Font download failed (' + response.status + '): ' + source.name);
  const bytes = Buffer.from(await response.arrayBuffer());
  const actualSha = gitBlobSha(bytes);
  if (actualSha !== source.gitBlobSha) {
    throw new Error('Font integrity check failed for ' + source.name + '. Expected ' + source.gitBlobSha + ', received ' + actualSha + '.');
  }
  await mkdir(sourceDir, { recursive: true });
  await writeFile(path, bytes);
  return path;
}

function gitBlobSha(bytes) {
  return createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex');
}

async function main() {
  if (await Promise.all(outputs.map(name => isUsable(join(outputDir, name)))).then(values => values.every(Boolean))) return;
  await mkdir(outputDir, { recursive: true });
  const [cjk, emoji] = await Promise.all(sources.map(download));
  const pythonScript = join(root, 'scripts', 'prepare-pdf-fonts.py');
  let result = spawnSync(process.env.PYTHON ?? 'python3', [pythonScript, cjk, emoji, outputDir], {
    cwd: root, encoding: 'utf8', timeout: 600_000, maxBuffer: 16 * 1024 * 1024
  });
  if (result.error?.code === 'ENOENT' && process.platform === 'win32') {
    result = spawnSync('py', ['-3', pythonScript, cjk, emoji, outputDir], {
      cwd: root, encoding: 'utf8', timeout: 600_000, maxBuffer: 16 * 1024 * 1024
    });
  }
  if (result.error) throw new Error('Could not run the PDF font subsetter. Install Python 3 and fonttools: ' + result.error.message);
  if (result.status !== 0) {
    const details = (result.stderr || result.stdout || '').trim();
    throw new Error('PDF font preparation failed. Install fonttools with "python -m pip install fonttools". ' + details);
  }
  for (const name of outputs) {
    if (!(await isUsable(join(outputDir, name)))) throw new Error('PDF font preparation did not produce ' + name + '.');
  }
  await writeFile(join(outputDir, 'manifest.json'), JSON.stringify({
    source: 'Noto Fonts; SIL Open Font License 1.1',
    cjkUnicodeCoverage: 'CJK radicals, punctuation, kana, bopomofo, Hangul, Unified Ideographs and extensions A-H',
    emojiUnicodeCoverage: 'Mapped emoji, pictographs and symbol codepoints in the Noto Emoji font',
    outputs
  }, null, 2) + '\n');
  process.stdout.write((result.stdout || 'Prepared PDF fallback fonts.') + '\n');
}

main().catch(error => {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
  process.exitCode = 1;
});
