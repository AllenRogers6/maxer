import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('offline WDC employer discovery scanner', () => {
  it('uses WDC provenance URLs, normalizes HTTP samples to HTTPS, and omits local paths', () => {
    const directory = mkdtempSync(join(tmpdir(), 'maxer-wdc-scanner-'));
    try {
      const shardPath = join(directory, 'sample-jobposting.nq.gz');
      const outputPath = join(directory, 'employers.json');
      const records = [
        '_:posting1 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/JobPosting> <http://www.retailer.example/jobs/1> .',
        '_:posting2 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/JobPosting> <https://www.retailer.example/jobs/2> .',
        '_:posting3 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/JobPosting> <https://shop.example/jobs/3> .',
        '_:posting4 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/JobPosting> <https://boards.greenhouse.io/retailer/jobs/4> .'
      ].join('\n') + '\n';
      writeFileSync(shardPath, gzipSync(records));
      execFileSync(process.execPath, [
        join(process.cwd(), 'scripts/discover-employers-wdc.mjs'),
        '--out', outputPath,
        '--limit', '1',
        shardPath
      ], { encoding: 'utf8' });

      const result = JSON.parse(readFileSync(outputPath, 'utf8')) as {
        candidateDomains: number;
        exportedCandidates: number;
        candidateLimit: number;
        inputs: string[];
        candidates: Array<{ domain: string; jobPostingRecords: number; samples: string[]; files: string[] }>;
      };
      expect(result.candidateDomains).toBe(2);
      expect(result.exportedCandidates).toBe(1);
      expect(result.candidateLimit).toBe(1);
      expect(result.inputs).toEqual([basename(shardPath)]);
      expect(JSON.stringify(result)).not.toContain(directory);
      expect(result.candidates[0]).toMatchObject({
        domain: 'retailer.example',
        jobPostingRecords: 2,
        files: ['sample-jobposting.nq.gz']
      });
      expect(result.candidates[0]?.samples).toEqual(['https://www.retailer.example/jobs/1', 'https://www.retailer.example/jobs/2']);
      expect(result.candidates[0]?.files).toHaveLength(1);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
  it('keeps a 1,000-candidate export below the 2 MiB API limit', () => {
    const directory = mkdtempSync(join(tmpdir(), 'maxer-wdc-size-'));
    try {
      const shardPath = join(directory, 'sample-jobposting.nq.gz');
      const outputPath = join(directory, 'employers.json');
      const records = Array.from({ length: 1000 }, (_, index) =>
        '_:posting' + index + ' <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/JobPosting> <https://employer-' + index + '.example/jobs/' + 'a'.repeat(400) + '> .'
      ).join('\n') + '\n';
      writeFileSync(shardPath, gzipSync(records));
      execFileSync(process.execPath, [
        join(process.cwd(), 'scripts/discover-employers-wdc.mjs'),
        '--out', outputPath,
        '--limit', '1000',
        shardPath
      ], { encoding: 'utf8' });
      const result = JSON.parse(readFileSync(outputPath, 'utf8')) as { candidates: Array<{ samples: string[]; files: string[] }> };
      expect(result.candidates).toHaveLength(1000);
      expect(result.candidates.every((item) => item.samples.length <= 1 && item.files.length <= 14)).toBe(true);
      expect(statSync(outputPath).size).toBeLessThan(2 * 1024 * 1024);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('keeps the scheduled workflow connected to real shard paths and bounded imports', () => {
    const workflow = readFileSync(join(process.cwd(), '.github/workflows/wdc-discovery.yml'), 'utf8');
    expect(workflow).toContain("\"${files[@]}\"");
    expect(workflow).not.toContain("\"\\${files[@]}\"");
    expect(workflow).toContain('const batchSize = 50;');
    expect(workflow).toContain('actions/cache/restore@v6');
    expect(workflow).toContain('steps.shards.outputs.release');
    expect(workflow).toContain('names.length > 256');
    expect(workflow).toContain('github.run_attempt');
    expect(workflow).toContain("'imported=true\\n'");
  });
  it('resumes completed shards from an atomic checkpoint after a later shard is interrupted', () => {
    const directory = mkdtempSync(join(tmpdir(), 'maxer-wdc-resume-'));
    try {
      const firstPath = join(directory, 'part_1.gz');
      const secondPath = join(directory, 'part_2.gz');
      const outputPath = join(directory, 'employers.json');
      const checkpointPath = join(directory, 'checkpoint.json');
      const firstRecord = '_:posting1 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/JobPosting> <https://first-retailer.example/jobs/1> .\n';
      const secondRecord = '_:posting2 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/JobPosting> <https://second-retailer.example/jobs/2> .\n';
      const firstGzip = gzipSync(firstRecord);
      const secondGzip = gzipSync(secondRecord);
      const corruptSecond = Buffer.from(secondGzip);
      corruptSecond[corruptSecond.length - 8] = (corruptSecond[corruptSecond.length - 8] ?? 0) ^ 0xff;
      writeFileSync(firstPath, firstGzip);
      writeFileSync(secondPath, corruptSecond);

      const script = join(process.cwd(), 'scripts/discover-employers-wdc.mjs');
      const args = ['--out', outputPath, '--checkpoint', checkpointPath, '--limit', '20', firstPath, secondPath];
      expect(() => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' })).toThrow(Error);

      const checkpoint = JSON.parse(readFileSync(checkpointPath, 'utf8')) as {
        processedInputs: string[];
        domains: Array<{ domain: string }>;
      };
      expect(checkpoint.processedInputs).toContain('0:part_1.gz:' + firstGzip.length);
      expect(checkpoint.domains.map((item) => item.domain)).toContain('first-retailer.example');

      writeFileSync(secondPath, secondGzip);
      const resumed = execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' });
      const result = JSON.parse(readFileSync(outputPath, 'utf8')) as {
        candidateDomains: number;
        processedShards: number;
        candidates: Array<{ domain: string }>;
      };
      expect(resumed).toContain('Wrote 2 of 2 employer-domain candidates');
      expect(result).toMatchObject({ candidateDomains: 2, processedShards: 2 });
      expect(result.candidates.map((item) => item.domain).toSorted()).toEqual(['first-retailer.example', 'second-retailer.example']);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('parses the WDC RDF subject or named graph and resumes inside a shard', () => {
    const directory = mkdtempSync(join(tmpdir(), 'maxer-wdc-in-shard-'));
    try {
      const shardPath = join(directory, 'part_1.gz');
      const outputPath = join(directory, 'employers.json');
      const checkpointPath = join(directory, 'checkpoint.json');
      const records = Array.from({ length: 15000 }, (_, index) =>
        (index % 2 === 0
          ? '<https://subject-employer.example/jobs/' + index + '>'
          : '_:posting' + index) +
        ' <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/JobPosting>' +
        (index % 2 === 0 ? '' : ' <https://graph-employer.example/jobs/' + index + '>') + ' .'
      ).join('\n') + '\n';
      writeFileSync(shardPath, gzipSync(records));
      const script = join(process.cwd(), 'scripts/discover-employers-wdc.mjs');
      const args = ['--out', outputPath, '--checkpoint', checkpointPath, '--checkpoint-lines', '10000', shardPath];
      expect(() => execFileSync(process.execPath, [script, ...args], {
        encoding: 'utf8',
        env: { ...process.env, MAXER_WDC_FAIL_AFTER_LINES: '10000' }
      })).toThrow(/durable in-shard checkpoint/);
      const checkpoint = JSON.parse(readFileSync(checkpointPath, 'utf8')) as {
        currentLine: number;
        processedInputs: string[];
        domains: Array<{ domain: string; jobPostingRecords: number }>;
      };
      expect(checkpoint.currentLine).toBe(10000);
      expect(checkpoint.processedInputs).toEqual([]);
      expect(checkpoint.domains.find((item) => item.domain === 'subject-employer.example')?.jobPostingRecords).toBe(5000);
      expect(checkpoint.domains.find((item) => item.domain === 'graph-employer.example')?.jobPostingRecords).toBe(5000);

      execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' });
      const result = JSON.parse(readFileSync(outputPath, 'utf8')) as {
        candidateDomains: number;
        linesRead: number;
        candidates: Array<{ domain: string; jobPostingRecords: number }>;
      };
      expect(result.candidateDomains).toBe(2);
      expect(result.linesRead).toBe(15000);
      expect(result.candidates).toEqual(expect.arrayContaining([
        expect.objectContaining({ domain: 'subject-employer.example', jobPostingRecords: 7500 }),
        expect.objectContaining({ domain: 'graph-employer.example', jobPostingRecords: 7500 })
      ]));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

});
