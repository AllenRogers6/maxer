#!/usr/bin/env node
import { createReadStream } from 'node:fs';
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { basename } from 'node:path';

const args = process.argv.slice(2);
function option(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
}
const output = option('--out');
const checkpoint = option('--checkpoint') ?? (output ? output + '.checkpoint.json' : null);
const requestedLimit = Number.parseInt(option('--limit') ?? process.env.MAXER_WDC_MAX_CANDIDATES ?? '5000', 10);
const candidateLimit = Number.isSafeInteger(requestedLimit) ? Math.max(1, Math.min(10000, requestedLimit)) : 5000;
const optionValues = new Set(['--out', '--checkpoint', '--limit'].flatMap((name) => {
  const index = args.indexOf(name);
  return index >= 0 ? [index + 1] : [];
}));
const inputs = args.filter((value, index) => value.endsWith('.gz') && !optionValues.has(index));
const reset = args.includes('--reset');
if (!output || !checkpoint || inputs.length === 0) {
  process.stderr.write('Usage: node scripts/discover-employers-wdc.mjs --out employers.json [--checkpoint checkpoint.json] [--limit 5000] [--reset] <jobposting-shard.nq.gz> [...shards]\n');
  process.exit(2);
}

const maxLinesValue = Number.parseInt(process.env.MAXER_WDC_MAX_LINES ?? '250000000', 10);
const maxLines = Number.isSafeInteger(maxLinesValue) ? Math.max(1000, maxLinesValue) : 250000000;
const release = (process.env.RELEASE ?? 'wdc-jobposting').trim().slice(0, 100) || 'wdc-jobposting';
const inputMetadata = await Promise.all(inputs.map(async (input) => {
  const details = await stat(input);
  if (!details.isFile() || details.size <= 0) throw new Error('WDC shard is empty or is not a regular file: ' + basename(input));
  return { name: basename(input), size: details.size };
}));
const inputKey = JSON.stringify({ release, inputs: inputMetadata });
const domains = new Map();
const processedInputs = new Set();
let linesRead = 0;
let matchingTriples = 0;

async function saveCheckpoint() {
  const payload = {
    version: 1,
    inputKey,
    release,
    processedInputs: [...processedInputs],
    linesRead,
    matchingTriples,
    domains: [...domains.values()]
  };
  const temporary = checkpoint + '.tmp';
  await writeFile(temporary, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
  await rename(temporary, checkpoint);
}

if (reset) {
  const { rm } = await import('node:fs/promises');
  await rm(checkpoint, { force: true });
}
try {
  const saved = JSON.parse(await readFile(checkpoint, 'utf8'));
  if (saved.version !== 1 || saved.inputKey !== inputKey || !Array.isArray(saved.domains) || !Array.isArray(saved.processedInputs)) {
    throw new Error('WDC checkpoint does not match the selected release and shard set; use --reset to start over.');
  }
  linesRead = Number.isSafeInteger(saved.linesRead) && saved.linesRead >= 0 ? saved.linesRead : 0;
  matchingTriples = Number.isSafeInteger(saved.matchingTriples) && saved.matchingTriples >= 0 ? saved.matchingTriples : 0;
  for (const item of saved.domains) {
    if (!item || typeof item.domain !== 'string' || !Number.isSafeInteger(item.jobPostingRecords) ||
        !Array.isArray(item.samples) || !Array.isArray(item.files)) continue;
    domains.set(item.domain, {
      domain: item.domain,
      jobPostingRecords: item.jobPostingRecords,
      samples: item.samples.filter((value) => typeof value === 'string').slice(0, 5),
      files: item.files.filter((value) => typeof value === 'string').slice(0, 14)
    });
  }
  for (const value of saved.processedInputs) if (typeof value === 'string') processedInputs.add(value);
  process.stderr.write('Restored checkpoint: ' + processedInputs.size + '/' + inputs.length + ' shards complete; ' + domains.size + ' domains retained.\n');
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
}

for (let index = 0; index < inputs.length; index++) {
  const input = inputs[index];
  const metadata = inputMetadata[index];
  const key = metadata.name + ':' + metadata.size;
  if (processedInputs.has(key)) {
    process.stderr.write('Skipping checkpointed shard ' + metadata.name + '.\n');
    continue;
  }
  const stream = createInterface({ input: createReadStream(input).pipe(createGunzip()), crlfDelay: Infinity });
  let shardLines = 0;
  let shardMatches = 0;
  for await (const line of stream) {
    if (++linesRead > maxLines) throw new Error('WDC line safety cap reached; split the input or raise MAXER_WDC_MAX_LINES explicitly.');
    shardLines++;
    if (!/schema\.org\/JobPosting/i.test(line) || !/22-rdf-syntax-ns#type|\/type\s/i.test(line)) continue;
    const sourceUrl = /<(https?:\/\/[^>\s]+)>\s*\.?\s*$/.exec(line)?.[1];
    if (!sourceUrl) continue;
    let url;
    try { url = new URL(sourceUrl); } catch { continue; }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port || url.toString().length > 512) continue;
    url.protocol = 'https:';
    url.hash = '';
    const domain = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    if (!/^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) continue;
    const item = domains.get(domain) ?? { domain, jobPostingRecords: 0, samples: [], files: [] };
    item.jobPostingRecords = Math.min(10_000_000, item.jobPostingRecords + 1);
    if (item.samples.length < 5 && !item.samples.includes(url.toString())) item.samples.push(url.toString());
    if (!item.files.includes(metadata.name) && item.files.length < 14) item.files.push(metadata.name.slice(0, 60));
    domains.set(domain, item);
    matchingTriples++;
    shardMatches++;
  }
  processedInputs.add(key);
  await saveCheckpoint();
  process.stderr.write('Checkpointed ' + metadata.name + '; shard lines=' + shardLines + '; shard records=' + shardMatches + '; completed=' + processedInputs.size + '/' + inputs.length + '; candidate domains=' + domains.size + '\n');
}

const rankedCandidates = [...domains.values()].sort((a, b) => b.jobPostingRecords - a.jobPostingRecords || a.domain.localeCompare(b.domain));
const candidates = rankedCandidates.slice(0, candidateLimit);
const result = {
  generatedAt: new Date().toISOString(),
  source: 'Web Data Commons Schema.org JobPosting N-Quads',
  sourceRelease: release,
  inputs: inputMetadata.map((item) => item.name),
  processedShards: processedInputs.size,
  linesRead,
  matchingTriples,
  candidateDomains: domains.size,
  exportedCandidates: candidates.length,
  candidateLimit,
  candidates
};
await writeFile(output, JSON.stringify(result, null, 2) + '\n', 'utf8');
process.stdout.write('Wrote ' + result.exportedCandidates + ' of ' + result.candidateDomains + ' employer-domain candidates to ' + output + '. Checkpoint: ' + checkpoint + '. Verify candidates before configuring sources.\n');
