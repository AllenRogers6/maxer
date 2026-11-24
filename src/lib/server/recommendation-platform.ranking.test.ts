import { describe, expect, it } from 'vitest';
import { buildPairwiseRankingPairs } from './recommendation-platform.js';

describe('pairwise recommendation learning', () => {
  it('creates preferred-versus-rejected comparisons only within the same recommendation session', () => {
    const pairs = buildPairwiseRankingPairs([
      { sessionId: 'session-a', features: [0.9, 0.2], relevant: true, weight: 2 },
      { sessionId: 'session-a', features: [0.7, 0.4], relevant: true, weight: 1 },
      { sessionId: 'session-a', features: [0.1, 0.8], relevant: false, weight: 1 },
      { sessionId: 'session-b', features: [0.8, 0.1], relevant: true, weight: 1 },
      { sessionId: 'session-c', features: [0.2, 0.9], relevant: false, weight: 1 }
    ]);
    expect(pairs).toHaveLength(2);
    expect(pairs.every((pair) => pair.preferred.sessionId === pair.rejected.sessionId)).toBe(true);
    expect(pairs.every((pair) => pair.preferred.relevant && !pair.rejected.relevant)).toBe(true);
    expect(pairs.map((pair) => pair.weight)).toEqual([Math.sqrt(2), 1]);
  });

  it('does not invent comparisons for sessions without both positive and negative feedback', () => {
    const pairs = buildPairwiseRankingPairs([
      { sessionId: 'only-positive', features: [1], relevant: true, weight: 1 },
      { sessionId: 'only-positive', features: [0.8], relevant: true, weight: 1 },
      { sessionId: 'only-negative', features: [0.2], relevant: false, weight: 1 }
    ]);
    expect(pairs).toEqual([]);
  });

  it('bounds pair weights to protect training from extreme outcome weighting', () => {
    const pairs = buildPairwiseRankingPairs([
      { sessionId: 'weighted', features: [1], relevant: true, weight: 100 },
      { sessionId: 'weighted', features: [0], relevant: false, weight: 0.01 }
    ]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]?.weight).toBe(0.1);
  });
});
