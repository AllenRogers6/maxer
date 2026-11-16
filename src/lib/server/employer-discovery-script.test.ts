import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
        '_:posting3 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/JobPosting> <https://shop.example/jobs/3> .'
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
      expect(result.candidates[0]?.samples).toEqual(['https://www.retailer.example/jobs/1']);
      expect(result.candidates[0]?.files).toHaveLength(1);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
