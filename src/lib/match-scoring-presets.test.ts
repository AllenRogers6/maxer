import { describe, expect, it } from 'vitest';
import { applyMatchScoringPreset, MATCH_SCORING_PRESETS } from './match-scoring-presets.js';

const signals = [
  { id: 'qualification', label: 'Qualification fit', type: 'builtin' as const, enabled: true, weight: 40 },
  { id: 'experience', label: 'Experience', type: 'builtin' as const, enabled: false, weight: 0 },
  { id: 'role', label: 'Role relevance', type: 'builtin' as const, enabled: true, weight: 20 },
  { id: 'location', label: 'Location fit', type: 'builtin' as const, enabled: true, weight: 12 },
  { id: 'compensation', label: 'Compensation', type: 'builtin' as const, enabled: true, weight: 8 },
  { id: 'plugins', label: 'Plugin adjustments', type: 'builtin' as const, enabled: true, weight: 7 },
  { id: 'custom-12345678', label: 'Portfolio', type: 'custom' as const, enabled: true, weight: 7, terms: ['portfolio'] }
];

describe('match scoring presets', () => {
  it('provides usable presets with at least one active scoring signal', () => {
    expect(MATCH_SCORING_PRESETS.length).toBeGreaterThanOrEqual(4);
    for (const preset of MATCH_SCORING_PRESETS) {
      expect(Object.values(preset.weights).some((weight) => weight > 0)).toBe(true);
      expect(Object.values(preset.weights).reduce((total, weight) => total + weight, 0)).toBe(100);
    }
  });

  it('changes built-in priorities and enablement while preserving custom signals', () => {
    const result = applyMatchScoringPreset(signals, 'skills-experience');
    expect(result.find((signal) => signal.id === 'experience')).toMatchObject({ enabled: true, weight: 25 });
    expect(result.find((signal) => signal.id === 'qualification')).toMatchObject({ enabled: true, weight: 20 });
    expect(result.find((signal) => signal.id === 'role')).toMatchObject({ enabled: true, weight: 10 });
    expect(result.find((signal) => signal.id === 'custom-12345678')).toEqual(signals.at(-1));
  });

  it('disables built-in signals assigned zero weight by a preset', () => {
    const result = applyMatchScoringPreset(signals, 'pay-focused');
    expect(result.find((signal) => signal.id === 'experience')).toMatchObject({ enabled: true, weight: 5 });
    expect(result.find((signal) => signal.id === 'location')).toMatchObject({ enabled: true, weight: 8 });
    expect(result.find((signal) => signal.id === 'plugins')).toMatchObject({ enabled: false, weight: 0 });
  });
});
