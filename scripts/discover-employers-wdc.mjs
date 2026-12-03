#!/usr/bin/env node
// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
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
const requestedCheckpointLines = Number.parseInt(option('--checkpoint-lines') ?? process.env.MAXER_WDC_CHECKPOINT_LINES ?? '10000', 10);
const checkpointLines = Number.isSafeInteger(requestedCheckpointLines) ? Math.max(1000, Math.min(100000, requestedCheckpointLines)) : 10000;
const optionValues = new Set(['--out', '--checkpoint', '--limit', '--checkpoint-lines'].flatMap((name) => {
  const index = args.indexOf(name);
  return index >= 0 ? [index + 1] : [];
}));
const inputs = args.filter((value, index) => value.endsWith('.gz') && !optionValues.has(index));
const reset = args.includes('--reset');
if (!output || !checkpoint || inputs.length === 0) {
  process.stderr.write('Usage: node scripts/discover-employers-wdc.mjs --out employers.json [--checkpoint checkpoint.json] [--checkpoint-lines 10000] [--limit 5000] [--reset] <jobposting-shard.nq.gz> [...shards]\n');
  process.exit(2);
}

const maxLinesValue = Number.parseInt(process.env.MAXER_WDC_MAX_LINES ?? '250000000', 10);
const maxLines = Number.isSafeInteger(maxLinesValue) ? Math.max(1000, maxLinesValue) : 250000000;
const failAfterLines = Number.parseInt(process.env.MAXER_WDC_FAIL_AFTER_LINES ?? '0', 10);
const release = (process.env.RELEASE ?? 'wdc-jobposting').trim().slice(0, 100) || 'wdc-jobposting';
const inputMetadata = await Promise.all(inputs.map(async (input) => {
  const details = await stat(input);
  if (!details.isFile() || details.size <= 0) throw new Error('WDC shard is empty or is not a regular file: ' + basename(input));
  return { name: basename(input), size: details.size };
}));
const inputKey = JSON.stringify({ release, inputs: inputMetadata });
const domains = new Map();
const sharedAtsHosts = new Set([
  'boards.greenhouse.io', 'job-boards.greenhouse.io', 'jobs.lever.co',
  'jobs.ashbyhq.com', 'careers.smartrecruiters.com', 'jobs.smartrecruiters.com', 'boards-api.greenhouse.io', 'governmentjobs.com'
]);
const processedInputs = new Set();
let linesRead = 0;
let matchingTriples = 0;
let currentInput = null;
let currentLine = 0;

async function saveCheckpoint() {
  const payload = {
    version: 2,
    inputKey,
    release,
    processedInputs: [...processedInputs],
    currentInput,
    currentLine,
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
  if (saved.version !== 1 && saved.version !== 2 || saved.inputKey !== inputKey ||
      !Array.isArray(saved.domains) || !Array.isArray(saved.processedInputs)) {
    throw new Error('WDC checkpoint does not match the selected release and shard set; use --reset to start over.');
  }
  linesRead = Number.isSafeInteger(saved.linesRead) && saved.linesRead >= 0 ? saved.linesRead : 0;
  matchingTriples = Number.isSafeInteger(saved.matchingTriples) && saved.matchingTriples >= 0 ? saved.matchingTriples : 0;
  currentInput = typeof saved.currentInput === 'string' ? saved.currentInput : null;
  currentLine = Number.isSafeInteger(saved.currentLine) && saved.currentLine >= 0 ? saved.currentLine : 0;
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
  process.stderr.write('Restored checkpoint: ' + processedInputs.size + '/' + inputs.length +
    ' shards complete; ' + domains.size + ' domains retained; line offset=' + currentLine + '.\n');
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
}

for (let index = 0; index < inputs.length; index++) {
  const input = inputs[index];
  const metadata = inputMetadata[index];
  const key = index + ':' + metadata.name + ':' + metadata.size;
  const legacyKey = metadata.name + ':' + metadata.size;
  if (processedInputs.has(key) || processedInputs.has(legacyKey)) {
    process.stderr.write('Skipping checkpointed shard ' + metadata.name + '.\n');
    continue;
  }
  if (currentInput && currentInput !== key) {
    throw new Error('Checkpoint points to a different shard; use the same ordered shard list or --reset.');
  }
  const resumeAt = currentInput === key ? currentLine : 0;
  currentInput = key;
  let shardLines = 0;
  let shardMatches = 0;
  let uncheckpointedLines = 0;
  const stream = createInterface({ input: createReadStream(input).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const line of stream) {
    shardLines++;
    if (shardLines <= resumeAt) continue;
    if (++linesRead > maxLines) throw new Error('WDC line safety cap reached; split the input or raise MAXER_WDC_MAX_LINES explicitly.');
    uncheckpointedLines++;
    if (line.length <= 2 * 1024 * 1024) {
      const quad = /^(<https?:\/\/[^>\s]{1,2048}>|_:[^\s]{1,2048})\s+<([^>\s]{1,2048})>\s+<([^>\s]{1,2048})>(?:\s+<([^>\s]{1,2048})>)?\s+\.\s*$/.exec(line);
      if (quad) {
        const predicate = quad[2] ?? '';
        const object = quad[3] ?? '';
        const subjectTerm = quad[1] ?? '';
        const subject = subjectTerm.startsWith('<') ? subjectTerm.slice(1, -1) : '';
        const graph = quad[4] ?? '';
        const isType = /(?:www\.)?w3\.org\/1999\/02\/22-rdf-syntax-ns#type$/i.test(predicate);
        const isJobPosting = /^https?:\/\/(?:www\.)?schema\.org\/JobPosting$/i.test(object);
        if (isType && isJobPosting) {
          // WDC commonly stores the source page in the named graph while the subject is a blank node.
          const sourceUrl = /^https?:\/\//i.test(subject) ? subject : graph;
          if (sourceUrl) {
            let url;
            try { url = new URL(sourceUrl); } catch { url = null; }
            if (url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
                !url.port && url.toString().length <= 512) {
              url.protocol = 'https:';
              url.hash = '';
              const domain = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
              if (!sharedAtsHosts.has(domain) &&
                  /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
                const item = domains.get(domain) ?? { domain, jobPostingRecords: 0, samples: [], files: [] };
                item.jobPostingRecords = Math.min(10_000_000, item.jobPostingRecords + 1);
                if (item.samples.length < 5 && !item.samples.includes(url.toString())) item.samples.push(url.toString());
                if (!item.files.includes(metadata.name) && item.files.length < 14) item.files.push(metadata.name.slice(0, 60));
                domains.set(domain, item);
                matchingTriples++;
                shardMatches++;
              }
            }
          }
        }
      }
    }
    if (uncheckpointedLines >= checkpointLines) {
      currentLine = shardLines;
      await saveCheckpoint();
      uncheckpointedLines = 0;
      if (failAfterLines > 0 && linesRead >= failAfterLines) throw new Error('Injected WDC interruption after durable in-shard checkpoint.');
    }
  }
  if (failAfterLines > 0 && linesRead >= failAfterLines) {
    currentLine = shardLines;
    await saveCheckpoint();
    throw new Error('Injected WDC interruption after durable in-shard checkpoint.');
  }
  processedInputs.add(key);
  currentInput = null;
  currentLine = 0;
  await saveCheckpoint();
  process.stderr.write('Checkpointed ' + metadata.name + '; shard lines=' + shardLines +
    '; shard records=' + shardMatches + '; completed=' + processedInputs.size + '/' + inputs.length +
    '; candidate domains=' + domains.size + '\n');
}

const rankedCandidates = [...domains.values()].toSorted((a, b) => b.jobPostingRecords - a.jobPostingRecords || a.domain.localeCompare(b.domain));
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
process.stdout.write('Wrote ' + result.exportedCandidates + ' of ' + result.candidateDomains +
  ' employer-domain candidates to ' + output + '. Checkpoint: ' + checkpoint + '. Verify candidates before configuring sources.\n');
