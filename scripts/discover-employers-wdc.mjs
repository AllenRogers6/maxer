#!/usr/bin/env node
import { createReadStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { basename } from 'node:path';

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const limitIndex = args.indexOf('--limit');
const output = outIndex >= 0 ? args[outIndex + 1] : null;
const requestedLimit = limitIndex >= 0
  ? Number.parseInt(args[limitIndex + 1] ?? '', 10)
  : Number.parseInt(process.env.MAXER_WDC_MAX_CANDIDATES ?? '1000', 10);
const candidateLimit = Number.isSafeInteger(requestedLimit) ? Math.max(1, Math.min(1000, requestedLimit)) : 1000;
const optionValues = new Set([outIndex + 1, limitIndex + 1]);
const inputs = args.filter((value, index) => value.endsWith('.gz') && !optionValues.has(index));
if (!output || inputs.length === 0) {
  process.stderr.write('Usage: node scripts/discover-employers-wdc.mjs --out employers.json [--limit 1000] <jobposting-shard.nq.gz> [...shards]\\n');
  process.exit(2);
}
const maxLines = Math.max(1000, Number.parseInt(process.env.MAXER_WDC_MAX_LINES ?? '250000000', 10) || 250000000);
const domains = new Map();
let linesRead = 0;
let matchingTriples = 0;
for (const input of inputs) {
  const stream = createInterface({ input: createReadStream(input).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const line of stream) {
    if (++linesRead > maxLines) throw new Error('WDC line safety cap reached; split the input or raise MAXER_WDC_MAX_LINES explicitly.');
    if (!/schema\.org\/JobPosting/i.test(line) || !/22-rdf-syntax-ns#type|\/type\s/i.test(line)) continue;
    // WDC's fourth N-Quads term is the source page URL (the provenance graph).
    const terms = [...line.matchAll(/<([^>]+)>/g)].map((match) => match[1] ?? '');
    const sourceUrl = terms[3] || terms[0];
    if (!sourceUrl) continue;
    let url;
    try { url = new URL(sourceUrl); } catch { continue; }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) continue;
    url.protocol = 'https:';
    url.hash = '';
    const domain = url.hostname.toLowerCase().replace(/^www\./, '');
    const item = domains.get(domain) ?? { domain, jobPostingRecords: 0, samples: [], files: [] };
    item.jobPostingRecords++;
    if (item.samples.length < 5 && !item.samples.includes(url.toString())) item.samples.push(url.toString());
    if (!item.files.includes(basename(input))) item.files.push(basename(input));
    domains.set(domain, item);
    matchingTriples++;
  }
  process.stderr.write('Scanned ' + basename(input) + '; lines=' + linesRead + '; candidate domains=' + domains.size + '\n');
}
const rankedCandidates = [...domains.values()].sort((a, b) => b.jobPostingRecords - a.jobPostingRecords || a.domain.localeCompare(b.domain));
const candidates = rankedCandidates.slice(0, candidateLimit).map((item) => ({
  ...item,
  samples: item.samples.slice(0, 5),
  files: item.files.slice(0, 20).map((name) => name.slice(0, 200))
}));
const result = { generatedAt: new Date().toISOString(), source: 'Web Data Commons Schema.org JobPosting N-Quads', sourceRelease: 'wdc-jobposting', inputs: inputs.map((input) => basename(input)), linesRead, matchingTriples, candidateDomains: domains.size, exportedCandidates: candidates.length, candidateLimit,
  candidates };
await writeFile(output, JSON.stringify(result, null, 2) + '\n', 'utf8');
process.stdout.write('Wrote ' + result.candidateDomains + ' employer-domain candidates to ' + output + '. Verify them before configuring sources.\n');
