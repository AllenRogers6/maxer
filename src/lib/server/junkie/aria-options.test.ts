import { describe, expect, it } from 'vitest';
import { createJunkieAriaOptionSnapshot, junkieExpectedOptionsMatch } from './aria-options.js';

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
  it('requires the reviewed option labels and values to match the live option set', () => {
    const expected = [
      { label: 'Remote', value: 'remote' },
      { label: 'Hybrid', value: 'hybrid' }
    ];
    expect(junkieExpectedOptionsMatch(expected, base.options)).toBe(true);
    expect(junkieExpectedOptionsMatch(
      [{ label: ' Remote ', value: 'remote' }, { label: 'Hybrid', value: 'hybrid' }],
      base.options
    )).toBe(true);
    expect(junkieExpectedOptionsMatch(expected, [
      ...base.options,
      { label: 'On-site', value: 'onsite', selected: false, disabled: false }
    ])).toBe(false);
    expect(junkieExpectedOptionsMatch(expected, [base.options[0]!])).toBe(false);
    expect(junkieExpectedOptionsMatch([
      { label: 'Remote', value: 'remote' },
      { label: 'Remote', value: 'remote' }
    ], base.options)).toBe(false);
  });

  it('ignores placeholder rows when matching a reviewed option set', () => {
    expect(junkieExpectedOptionsMatch([
      { label: 'Select an option', value: '' },
      { label: 'Remote', value: 'remote' },
      { label: 'Hybrid', value: 'hybrid' }
    ], [
      { label: 'Select an option', value: '', selected: false, disabled: false },
      ...base.options
    ])).toBe(true);
    expect(junkieExpectedOptionsMatch(
      [{ label: 'Select an option', value: '' }],
      [{ label: 'Select an option', value: '', selected: false, disabled: false }]
    )).toBe(false);
    expect(junkieExpectedOptionsMatch([
      { label: 'Select an option', value: '' },
      { label: 'Remote', value: 'remote' }
    ], [
      { label: 'Select an option', value: '', selected: false, disabled: false },
      base.options[0]!
    ])).toBe(true);
  });

  it('rejects unsafe snapshot limits', () => {
    expect(() => createJunkieAriaOptionSnapshot(base, 0)).toThrow(RangeError);
    expect(() => createJunkieAriaOptionSnapshot(base, 5001)).toThrow(RangeError);
  });
});
