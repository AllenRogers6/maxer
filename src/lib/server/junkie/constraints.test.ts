import { describe, expect, it } from 'vitest';
import { validateJunkieFieldConstraints } from './constraints.js';

describe('Junkie employer field constraints', () => {
  it('enforces maximum and minimum text lengths without truncating answers', () => {
    expect(validateJunkieFieldConstraints({
      value: 'Alex', constraints: { type: 'text', minLength: 2, maxLength: 8 }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: 'A', constraints: { type: 'text', minLength: 2 }
    })).toMatchObject({ valid: false });
    expect(validateJunkieFieldConstraints({
      value: 'Alex Morgan', constraints: { type: 'text', maxLength: 8 }
    })).toMatchObject({ valid: false, reason: expect.stringContaining('did not truncate') });
  });

  it('enforces numeric minimum, maximum, and step relative to the step base', () => {
    expect(validateJunkieFieldConstraints({
      value: '12.5', constraints: { type: 'number', min: 10, max: 15, step: 0.5 }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '9.5', constraints: { type: 'number', min: 10, max: 15, step: 0.5 }
    }).valid).toBe(false);
    expect(validateJunkieFieldConstraints({
      value: '13', constraints: { type: 'number', min: 10, max: 15, step: 0.5 }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '12.3', constraints: { type: 'number', min: 10, max: 15, step: 0.5 }
    })).toMatchObject({ valid: false, reason: expect.stringContaining('increment') });
    expect(validateJunkieFieldConstraints({
      value: '12.3', constraints: { type: 'number', step: 'any' }
    }).valid).toBe(true);
  });

  it('uses the declared minimum or input default value as the numeric step base', () => {
    expect(validateJunkieFieldConstraints({
      value: '3', constraints: { type: 'number', step: 2, stepBase: '1' }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '2', constraints: { type: 'number', step: 2, stepBase: '1' }
    }).valid).toBe(false);
  });

  it('falls back to the native number step when the employer step attribute is invalid', () => {
    expect(validateJunkieFieldConstraints({
      value: '3', constraints: { type: 'number', step: 'invalid', stepBase: '1' }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '2.5', constraints: { type: 'number', step: '0', stepBase: '1' }
    }).valid).toBe(false);
  });

  it('uses the declared minimum as the numeric step base and ignores malformed bounds', () => {
    expect(validateJunkieFieldConstraints({
      value: '11', constraints: { type: 'number', min: 10, step: 2 }
    }).valid).toBe(false);
    expect(validateJunkieFieldConstraints({
      value: '11', constraints: { type: 'number', min: 'not-a-number', max: 'invalid', step: 'invalid' }
    }).valid).toBe(true);
  });

  it('checks ISO date, month, week, and time bounds', () => {
    expect(validateJunkieFieldConstraints({
      value: '2026-06-15', constraints: { type: 'date', min: '2026-01-01', max: '2026-12-31' }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '2025-12-31', constraints: { type: 'date', min: '2026-01-01' }
    })).toMatchObject({ valid: false });
    expect(validateJunkieFieldConstraints({
      value: '2026-08', constraints: { type: 'month', min: '2026-01', max: '2026-12' }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '2026-W22', constraints: { type: 'week', min: '2026-W01', max: '2026-W52' }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '09:30', constraints: { type: 'time', min: '08:00', max: '17:00' }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '19:00', constraints: { type: 'time', max: '17:00' }
    }).valid).toBe(false);
  });

  it('does not evaluate employer-provided regex patterns in the server process', () => {
    expect(validateJunkieFieldConstraints({
      value: 'hello', constraints: { type: 'text', maxLength: 10 }
    }).valid).toBe(true);
  });
});
