// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = join(root, 'static', 'fonts', '.source');
const outputDir = join(root, 'static', 'fonts', 'generated');
const GENERATOR_VERSION = 3;
const sources = [
  {
    id: 'cjkJp', name: 'NotoSansCJKjp-VF.ttf',
    commit: 'f8d157532fbfaeda587e826d4cd5b21a49186f7c',
    url: 'https://raw.githubusercontent.com/notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/Variable/TTF/NotoSansCJKjp-VF.ttf',
    gitBlobSha: '1196f022592989cd6a66cac06cddf81043bd53ba'
  },
  {
    id: 'cjkSc', name: 'NotoSansCJKsc-VF.ttf',
    commit: 'f8d157532fbfaeda587e826d4cd5b21a49186f7c',
    url: 'https://raw.githubusercontent.com/notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/Variable/TTF/NotoSansCJKsc-VF.ttf',
    gitBlobSha: 'e67840913223f5c5db60570ce5bf001b0e079d42'
  },
  {
    id: 'cjkTc', name: 'NotoSansCJKtc-VF.ttf',
    commit: 'f8d157532fbfaeda587e826d4cd5b21a49186f7c',
    url: 'https://raw.githubusercontent.com/notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/Variable/TTF/NotoSansCJKtc-VF.ttf',
    gitBlobSha: 'd79f331eab03b428a04a1292f2f046a0f7ff3676'
  },
  {
    id: 'cjkKr', name: 'NotoSansCJKkr-VF.ttf',
    commit: 'f8d157532fbfaeda587e826d4cd5b21a49186f7c',
    url: 'https://raw.githubusercontent.com/notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/Variable/TTF/NotoSansCJKkr-VF.ttf',
    gitBlobSha: 'cb979706f19a35963d69ebe76686de756b17d05d'
  },
  {
    id: 'emojiMono', name: 'NotoEmoji-VF.ttf',
    commit: 'beac00e60be3fc036dcac3f79923dc9445c14547',
    url: 'https://raw.githubusercontent.com/google/fonts/beac00e60be3fc036dcac3f79923dc9445c14547/ofl/notoemoji/NotoEmoji%5Bwght%5D.ttf',
    gitBlobSha: 'c2c26ab612a88a8610ff9cfbb89299bf2aea6c7a'
  },
  {
    id: 'emojiColor', name: 'NotoColorEmoji.ttf',
    commit: '1ffdd21391dd1f25c081fa93a9dea0c7c029442b',
    url: 'https://raw.githubusercontent.com/googlefonts/noto-emoji/1ffdd21391dd1f25c081fa93a9dea0c7c029442b/2D/fonts/NotoColorEmoji.ttf',
    gitBlobSha: 'e605743d05f261634f0b3f68a439d9b557d8f335'
  },
  {
    id: 'emojiSequences', name: 'emoji-test.txt',
    version: '18.0',
    url: 'https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt',
    sha256: '8f3735cda1f92a779d78af67cf86066bb1f07143dc22f2ac29394d9bc57ab21a'
  }
];
const iconFontSources = [
  {
    id: 'symbolsRounded', name: 'material-symbols-rounded-latin-400-normal.woff2',
    output: 'MaterialSymbolsRounded.woff2',
    commit: '5a72889057f592bb0659629e38337359f94d53b2',
    url: 'https://raw.githubusercontent.com/fontsource/font-files/5a72889057f592bb0659629e38337359f94d53b2/fonts/icons/material-symbols-rounded/files/material-symbols-rounded-latin-400-normal.woff2',
    gitBlobSha: '49c5a8eebae4526e30424c7552c44156b56d23e6'
  },
  {
    id: 'symbolsOutlined', name: 'material-symbols-outlined-latin-400-normal.woff2',
    output: 'MaterialSymbolsOutlined.woff2',
    commit: '5a72889057f592bb0659629e38337359f94d53b2',
    url: 'https://raw.githubusercontent.com/fontsource/font-files/5a72889057f592bb0659629e38337359f94d53b2/fonts/icons/material-symbols-outlined/files/material-symbols-outlined-latin-400-normal.woff2',
    gitBlobSha: 'a1b0209dab996b4258511b6a5c9d518b1c80837c'
  },
  {
    id: 'symbolsSharp', name: 'material-symbols-sharp-latin-400-normal.woff2',
    output: 'MaterialSymbolsSharp.woff2',
    commit: '5a72889057f592bb0659629e38337359f94d53b2',
    url: 'https://raw.githubusercontent.com/fontsource/font-files/5a72889057f592bb0659629e38337359f94d53b2/fonts/icons/material-symbols-sharp/files/material-symbols-sharp-latin-400-normal.woff2',
    gitBlobSha: 'd079d4f59d74024cc24fc35b0ac5375e7ca9c10a'
  }
];
const outputs = [
  'NotoSansCJK-Regular.ttf',
  'NotoSansCJKSC-Regular.ttf',
  'NotoSansCJKTC-Regular.ttf',
  'NotoSansCJKKR-Regular.ttf',
  'NotoEmoji-Regular.ttf',
  'NotoEmojiColor.rgba.zlib',
  'NotoEmojiColor.json'
];

async function isUsable(path) {
  try { return (await stat(path)).size > 100_000; }
  catch { return false; }
}

function gitBlobSha(bytes) {
  return createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex');
}

function sourceIsValid(bytes, source) {
  if (source.sha256) return createHash('sha256').update(bytes).digest('hex') === source.sha256;
  return gitBlobSha(bytes) === source.gitBlobSha;
}

async function download(source) {
  const path = join(sourceDir, source.name);
  if (await isUsable(path)) {
    const existing = await readFile(path);
    if (sourceIsValid(existing, source)) return path;
  }
  const response = await fetch(source.url, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok) throw new Error('Font/data download failed (' + response.status + '): ' + source.name);
  const bytes = Buffer.from(await response.arrayBuffer());
  const actualSha = source.sha256 ? createHash('sha256').update(bytes).digest('hex') : gitBlobSha(bytes);
  const expectedSha = source.sha256 ?? source.gitBlobSha;
  if (actualSha !== expectedSha) {
    throw new Error('Source integrity check failed for ' + source.name + '. Expected ' + expectedSha + ', received ' + actualSha + '.');
  }
  await mkdir(sourceDir, { recursive: true });
  await writeFile(path, bytes);
  return path;
}

async function generatedAssetsAreCurrent() {
  try {
    const manifest = JSON.parse(await readFile(join(outputDir, 'manifest.json'), 'utf8'));
    if (manifest.generatorVersion !== GENERATOR_VERSION) return false;
    for (const source of sources) {
      if ((source.sha256 && manifest.sources?.[source.id]?.sha256 !== source.sha256) ||
          (source.gitBlobSha && manifest.sources?.[source.id]?.gitBlobSha !== source.gitBlobSha)) return false;
    }
    if (!manifest.iconFonts || Object.keys(manifest.iconFonts).length !== iconFontSources.length) return false;
    for (const source of iconFontSources) {
      const bytes = await readFile(join(outputDir, source.output));
      const expected = manifest.iconFonts[source.output]?.sha256;
      if (bytes.length <= 100_000 || manifest.iconFonts[source.output]?.gitBlobSha !== source.gitBlobSha ||
          !expected || createHash('sha256').update(bytes).digest('hex') !== expected) return false;
    }
    for (const name of outputs) {
      const bytes = await readFile(join(outputDir, name));
      const expected = manifest.outputs?.[name]?.sha256;
      const minimum = name.endsWith('.json') ? 1000 : 100_000;
      if (bytes.length <= minimum || !expected ||
          createHash('sha256').update(bytes).digest('hex') !== expected) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (await generatedAssetsAreCurrent()) return;
  await mkdir(outputDir, { recursive: true });
  const downloaded = await Promise.all(sources.map(download));
  const pythonScript = join(root, 'scripts', 'prepare-pdf-fonts.py');
  const args = [pythonScript, ...downloaded, outputDir];
  let result = spawnSync(process.env.PYTHON ?? 'python3', args, {
    cwd: root, encoding: 'utf8', timeout: 900_000, maxBuffer: 32 * 1024 * 1024
  });
  if (result.error?.code === 'ENOENT' && process.platform === 'win32') {
    result = spawnSync('py', ['-3', ...args], {
      cwd: root, encoding: 'utf8', timeout: 900_000, maxBuffer: 32 * 1024 * 1024
    });
  }
  if (result.error) throw new Error('Could not run the PDF font asset generator. Install Python 3, fonttools and Pillow: ' + result.error.message);
  if (result.status !== 0) {
    const details = (result.stderr || result.stdout || '').trim();
    throw new Error('PDF font asset generation failed. Install dependencies with "python -m pip install -r requirements-pdf-fonts.txt". ' + details);
  }
  const generatedIconFonts = {};
  const downloadedIconFonts = await Promise.all(iconFontSources.map(download));
  for (let index = 0; index < iconFontSources.length; index++) {
    const source = iconFontSources[index];
    const bytes = await readFile(downloadedIconFonts[index]);
    if (bytes.length <= 100_000) throw new Error('Material Symbols font preparation did not produce a valid ' + source.output + '.');
    await writeFile(join(outputDir, source.output), bytes);
    generatedIconFonts[source.output] = {
      bytes: bytes.length,
      gitBlobSha: source.gitBlobSha,
      sha256: createHash('sha256').update(bytes).digest('hex')
    };
  }
  const generated = {};
  for (const name of outputs) {
    const bytes = await readFile(join(outputDir, name));
    const minimum = name.endsWith('.json') ? 1000 : 100_000;
    if (bytes.length <= minimum) throw new Error('PDF font preparation did not produce a valid ' + name + '.');
    generated[name] = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  await writeFile(join(outputDir, 'manifest.json'), JSON.stringify({
    generatorVersion: GENERATOR_VERSION,
    source: 'Noto Fonts; SIL Open Font License 1.1; Unicode Emoji 18.0 data',
    sources: Object.fromEntries(sources.map((source) => [source.id, {
      commit: source.commit, ...(source.version ? { version: source.version } : {}), ...(source.gitBlobSha ? { gitBlobSha: source.gitBlobSha } : {}), ...(source.sha256 ? { sha256: source.sha256 } : {})
    }])),
    cjkUnicodeCoverage: 'Separate mapped Han, kana, Hangul, Bopomofo, Box Drawing, punctuation and fullwidth regional faces for Japanese, Simplified Chinese, Traditional Chinese and Korean',
    emojiCoverage: 'Shaped, color Unicode 18.0 fully-qualified RGI emoji grapheme clusters rendered through Pillow RAQM/HarfBuzz from Noto Color Emoji',
    iconFontSource: 'Fontsource Material Symbols; upstream commit 5a72889057f592bb0659629e38337359f94d53b2',
    iconFonts: generatedIconFonts,
    outputs: generated
  }, null, 2) + '\n');
  process.stdout.write((result.stdout || 'Prepared regional CJK and shaped color emoji assets.') + '\n');
}

main().catch(error => {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
  process.exitCode = 1;
});
