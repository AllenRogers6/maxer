import { describe, expect, it } from 'vitest';
import {
  aggregateCrossJobRequirementGaps,
  buildPossibleEvidenceSuggestions,
  cosineSimilarityInt8,
  estimateLearnedSemanticWeight,
  findNearDuplicateJobGroups,
  findVerbatimSourceSpan,
  isEligibilityOrScreeningRequirement,
  prefixNomicEmbeddingText,
  quantizeEmbeddingInt8,
  reciprocalRankFusion,
  truncateMatryoshkaEmbedding,
  validateVerbatimRequirementExtraction
} from './local-ai-intelligence.js';

describe('local AI retrieval intelligence', () => {
  it('applies the Nomic v1.5 document and query task prefixes', () => {
    expect(prefixNomicEmbeddingText('search_document','TypeScript and SQL')).toBe('search_document: TypeScript and SQL');
    expect(prefixNomicEmbeddingText('search_query','Backend engineering')).toBe('search_query: Backend engineering');
    expect(() => prefixNomicEmbeddingText('search_query','   ')).toThrow(Error);
  });

  it('recovers literal source spans when deterministic parsing normalizes whitespace', () => {
    const source = 'Required Qualifications\\r\\n• 3+ years   of experience in TypeScript.';
    const quote = findVerbatimSourceSpan(source, '3+ years of experience in TypeScript.');
    expect(quote).toBe('3+ years   of experience in TypeScript.');
    expect(source.includes(quote ?? '')).toBe(true);
    expect(findVerbatimSourceSpan(source, 'Kubernetes')).toBeNull();
  });

  it('fuses keyword and semantic rankings without double-counting repeated IDs', () => {
    const fused = reciprocalRankFusion([
      ['exact-title', 'shared', 'skills'],
      ['shared', 'semantic', 'exact-title', 'shared']
    ]);
    expect(fused.get('shared')).toBeGreaterThan(fused.get('exact-title')!);
    expect(fused.get('exact-title')).toBeGreaterThan(fused.get('skills')!);
    expect(fused.get('shared')).toBeLessThanOrEqual(1);
  });

  it('truncates Matryoshka vectors and renormalizes the retained dimensions', () => {
    const source = Float32Array.from({ length: 768 }, (_, index) => index < 256 ? 1 : 3);
    const result = truncateMatryoshkaEmbedding(source, 256);
    expect(result).toHaveLength(256);
    expect(result[0]).toBeLessThan(0);
    expect(Math.sqrt(result.reduce((sum, value) => sum + value * value, 0))).toBeCloseTo(1, 5);
    expect(() => truncateMatryoshkaEmbedding(source.slice(0, 128), 256)).toThrow(Error);
  });

  it('learns semantic weight only with enough balanced explicit feedback and clamps it', () => {
    const insufficient = estimateLearnedSemanticWeight([
      { similarity: 0.9, label: 1, outcome: 'saved' }
    ]);
    expect(insufficient.ready).toBe(false);
    expect(insufficient.weightPercent).toBe(15);

    const positive = Array.from({ length: 20 }, () => ({ similarity: 0.9, label: 1 as const, outcome: 'saved' as const }));
    const negative = Array.from({ length: 20 }, () => ({ similarity: 0.1, label: -1 as const, outcome: 'hidden' as const }));
    const estimate = estimateLearnedSemanticWeight([...positive, ...negative]);
    expect(estimate.ready).toBe(true);
    expect(estimate.weightPercent).toBe(30);
    expect(estimate.positiveSamples).toBe(20);
    expect(estimate.negativeSamples).toBe(20);

    expect(estimateLearnedSemanticWeight([
      ...Array.from({ length: 10 }, () => ({ similarity: 0.1, label: 1 as const, outcome: 'applied' as const })),
      ...Array.from({ length: 10 }, () => ({ similarity: 0.9, label: -1 as const, outcome: 'low_quality' as const }))
    ]).weightPercent).toBe(0);
  });

  it('quantizes normalized vectors with bounded cosine error', () => {
    const a = Float32Array.from([0.5, 0.5, 0.5, 0.5]);
    const b = Float32Array.from([0.5, 0.49, 0.51, 0.5]);
    const qa = quantizeEmbeddingInt8(a);
    const qb = quantizeEmbeddingInt8(b);
    expect(cosineSimilarityInt8(qa, qb)).toBeGreaterThan(0.99);
  });

  it('clusters near duplicates only when employer and title agree', () => {
    const description = 'Build software systems with TypeScript, Node.js, SQL, tests, monitoring, and production support. Work with product engineering teams to maintain reliable services.';
    const groups = findNearDuplicateJobGroups([
      { id: 'one', employerName: 'Example Inc.', title: 'Software Engineer', descriptionText: description },
      { id: 'two', employerName: 'Example LLC', title: 'Software Engineer', descriptionText: description },
      { id: 'three', employerName: 'Other Company', title: 'Software Engineer', descriptionText: description },
      { id: 'four', employerName: 'Example Inc.', title: 'Customer Support Specialist', descriptionText: description }
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.jobIds).toEqual(expect.arrayContaining(['one', 'two']));
  });

  it('accepts model-extracted requirements only when each requirement is verbatim in its quote', () => {
    const source = 'Required: three years of Python experience and knowledge of PostgreSQL.';
    const accepted = validateVerbatimRequirementExtraction(source, [
      { requirement: 'three years of Python experience', category: 'experience', sourceQuote: 'Required: three years of Python experience' },
      { requirement: 'PostgreSQL', category: 'skills', sourceQuote: 'knowledge of PostgreSQL' },
      { requirement: 'Kubernetes certification', category: 'certifications', sourceQuote: 'knowledge of PostgreSQL' },
      { requirement: 'three years of Python experience', category: 'unknown', sourceQuote: 'three years of Python experience' }
    ]);
    expect(accepted).toHaveLength(2);
    expect(accepted.every((item) => source.includes(item.sourceQuote))).toBe(true);
    const malformed = { requirement: 42, category: null, sourceQuote: [] } as never;
    expect(validateVerbatimRequirementExtraction(source, [malformed])).toEqual([]);
  });

  it('excludes legal eligibility and screening requirements even when categorized as ordinary requirements', () => {
    expect(isEligibilityOrScreeningRequirement('Work authorization required','required')).toBe(true);
    expect(isEligibilityOrScreeningRequirement('Must pass a background check','required')).toBe(true);
    expect(isEligibilityOrScreeningRequirement('TypeScript experience','skills')).toBe(false);
  });

  it('aggregates profile gaps across saved jobs without interpreting missing evidence as lack of ability', () => {
    const gaps = aggregateCrossJobRequirementGaps([
      { jobId: 'a', jobTitle: 'Engineer', employerName: 'A', requirement: 'Kubernetes', category: 'skills' },
      { jobId: 'b', jobTitle: 'Developer', employerName: 'B', requirement: 'Kubernetes', category: 'skills' },
      { jobId: 'c', jobTitle: 'Developer', employerName: 'C', requirement: 'AWS', category: 'skills' },
      { jobId: 'd', jobTitle: 'Analyst', employerName: 'D', requirement: 'work authorization', category: 'visaSponsorship' }
    ], ['TypeScript', 'PostgreSQL']);
    expect(gaps.find((item) => item.requirement === 'Kubernetes')?.savedJobCount).toBe(2);
    expect(gaps.some((item) => item.requirement === 'work authorization')).toBe(false);
    const goGap = aggregateCrossJobRequirementGaps([
      { jobId: 'e', jobTitle: 'Developer', employerName: 'E', requirement: 'Go', category: 'skills' }
    ], ['Google Cloud']);
    expect(goGap).toEqual([expect.objectContaining({ requirement: 'Go', savedJobCount: 1 })]);
  });

  it('returns possible evidence suggestions without marking them supported', () => {
    const suggestions = buildPossibleEvidenceSuggestions([
      { requirement: 'distributed systems', category: 'skills', sourceQuote: 'Experience with distributed systems', embedding: [1, 0] },
      { requirement: 'work authorization', category: 'required', sourceQuote: 'Must be authorized to work', embedding: [1, 0] }
    ], [
      { id: 'entry-1', label: 'Built distributed services', embedding: [1, 0] },
      { id: 'entry-2', label: 'Designed SQL schemas', embedding: [0, 1] }
    ]);
    expect(suggestions).toEqual([expect.objectContaining({
      requirement: 'distributed systems',
      entryId: 'entry-1',
      sourceQuote: 'Experience with distributed systems',
      status: 'possible_match_requires_confirmation'
    })]);
    expect(suggestions[0]).not.toHaveProperty('supported', true);
  });
});
