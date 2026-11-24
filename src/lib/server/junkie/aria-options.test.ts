import { describe, expect, it } from 'vitest';
import { createJunkieAriaOptionSnapshot } from './aria-options.js';

const base = {
  role: 'combobox',
  expanded: true,
  selected: [],
  ambiguous: false,
  scope: ['trigger:work-mode', 'controlled:work-mode-list'],
  options: [
    { label: 'Remote', value: 'remote', selected: false, disabled: false },
    { label: 'Hybrid', value: 'hybrid', selected: false, disabled: false }
  ],
  expectedOptionCount: 2,
  truncated: false
};
describe('Junkie ARIA option snapshots', () => {
  it('creates stable option IDs and a complete versioned snapshot', () => {
    const snapshot = createJunkieAriaOptionSnapshot(base);
    expect(snapshot.optionsComplete).toBe(true);
    expect(snapshot.optionCount).toBe(2);
    expect(snapshot.totalOptionCount).toBe(2);
    expect(snapshot.snapshotId).toMatch(/^[a-f0-9]{32}$/);
    expect(snapshot.options[0]?.optionId).toMatch(/^[a-f0-9]{24}$/);
    expect(snapshot.options[0]?.optionId).not.toBe(snapshot.options[1]?.optionId);
  });
  it('does not change the snapshot when only selected state changes', () => {
    const first = createJunkieAriaOptionSnapshot(base);
    const selected = createJunkieAriaOptionSnapshot({
      ...base, selected: ['Remote'],
      options: base.options.map((option) => ({ ...option, selected: option.value === 'remote' }))
    });
    expect(selected.snapshotId).toBe(first.snapshotId);
  });
  it('changes the snapshot when option identity, disabled state, order, or scope changes', () => {
    const first = createJunkieAriaOptionSnapshot(base);
    expect(createJunkieAriaOptionSnapshot({ ...base, options: [...base.options].reverse() }).snapshotId).not.toBe(first.snapshotId);
    expect(createJunkieAriaOptionSnapshot({
      ...base, options: base.options.map((option, index) => index ? option : { ...option, disabled: true })
    }).snapshotId).not.toBe(first.snapshotId);
    expect(createJunkieAriaOptionSnapshot({ ...base, scope: ['trigger:other'] }).snapshotId).not.toBe(first.snapshotId);
  });
  it('marks partial, ambiguous, empty, and capped option lists incomplete', () => {
    expect(createJunkieAriaOptionSnapshot({ ...base, expectedOptionCount: 10 }).optionsComplete).toBe(false);
    expect(createJunkieAriaOptionSnapshot({ ...base, ambiguous: true }).optionsComplete).toBe(false);
    expect(createJunkieAriaOptionSnapshot({ ...base, options: [] }).optionsComplete).toBe(false);
    expect(createJunkieAriaOptionSnapshot({ ...base, truncated: true }).optionsComplete).toBe(false);
  });
  it('rejects unsafe snapshot limits', () => {
    expect(() => createJunkieAriaOptionSnapshot(base, 0)).toThrow(RangeError);
    expect(() => createJunkieAriaOptionSnapshot(base, 5001)).toThrow(RangeError);
  });
});
