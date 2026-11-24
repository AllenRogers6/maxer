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
    expect(validateJunkieFieldConstraints({
      value: '23:00', constraints: { type: 'time', min: '22:00', max: '02:00' }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '01:00', constraints: { type: 'time', min: '22:00', max: '02:00' }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '12:00', constraints: { type: 'time', min: '22:00', max: '02:00' }
    })).toMatchObject({ valid: false });
  });

  it('enforces native temporal step increments for date, month, week, time, and datetime-local', () => {
    expect(validateJunkieFieldConstraints({
      value: '2026-06-16', constraints: { type: 'date', min: '2026-06-01', step: 7 }
    })).toMatchObject({ valid: false, reason: expect.stringContaining('increment') });
    expect(validateJunkieFieldConstraints({
      value: '2026-06-08', constraints: { type: 'date', min: '2026-06-01', step: 7 }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '2026-03', constraints: { type: 'month', min: '2026-01', step: 2 }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '1970-01', constraints: { type: 'month', step: 7 }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '2026-W03', constraints: { type: 'week', min: '2026-W01', step: 2 }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '1970-W03', constraints: { type: 'week', step: 2 }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '1970-W02', constraints: { type: 'week', step: 2 }
    })).toMatchObject({ valid: false, reason: expect.stringContaining('increment') });
    expect(validateJunkieFieldConstraints({
      value: '2026-02-30', constraints: { type: 'date', step: 1 }
    })).toMatchObject({ valid: false });
    expect(validateJunkieFieldConstraints({
      value: '2026-06-15T09:30', constraints: { type: 'datetime-local', step: 60 }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '2026-06-15T09:30:30', constraints: { type: 'datetime-local', step: 60 }
    })).toMatchObject({ valid: false, reason: expect.stringContaining('increment') });
    expect(validateJunkieFieldConstraints({
      value: '09:15', constraints: { type: 'time', min: '09:00', step: 900 }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '09:20', constraints: { type: 'time', min: '09:00', step: 900 }
    })).toMatchObject({ valid: false, reason: expect.stringContaining('increment') });
    expect(validateJunkieFieldConstraints({
      value: '2026-06-15T09:30', constraints: { type: 'datetime-local', min: '2026-06-15T09:00', step: 1800 }
    }).valid).toBe(true);
    expect(validateJunkieFieldConstraints({
      value: '2026-06-15T09:40', constraints: { type: 'datetime-local', min: '2026-06-15T09:00', step: 1800 }
    })).toMatchObject({ valid: false, reason: expect.stringContaining('increment') });
    expect(validateJunkieFieldConstraints({
      value: '09:20', constraints: { type: 'time', step: 'any' }
    }).valid).toBe(true);
  });

  it('does not evaluate employer-provided regex patterns in the server process', () => {
    expect(validateJunkieFieldConstraints({
      value: 'hello', constraints: { type: 'text', maxLength: 10 }
    }).valid).toBe(true);
  });
});
