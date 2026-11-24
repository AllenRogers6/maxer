export interface JunkieFieldConstraints {
  type?: string;
  min?: string | number;
  max?: string | number;
  step?: string | number;
  stepBase?: string | number;
  minLength?: number;
  maxLength?: number;
}

export interface JunkieConstraintValidation {
  valid: boolean;
  reason?: string;
}

function finiteConstraint(value: string | number | undefined): number | null {
  if (value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function validateTemporalBounds(type: string, value: string, min: string | number | undefined, max: string | number | undefined): JunkieConstraintValidation {
  const lower = typeof min === 'string' ? min : String(min ?? '');
  const upper = typeof max === 'string' ? max : String(max ?? '');
  if (!lower && !upper) return { valid: true };

  const format = type === 'month' ? /^\d{4}-\d{2}$/ :
    type === 'week' ? /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/ :
      type === 'time' ? /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/ :
        type === 'datetime-local' ? /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/ :
          /^\d{4}-\d{2}-\d{2}$/;
  if (!format.test(value)) return { valid: false, reason: 'The answer does not match the employer field date or time format.' };
  if (lower && format.test(lower) && value < lower) return { valid: false, reason: 'The answer is earlier than the employer field minimum.' };
  if (upper && format.test(upper) && value > upper) return { valid: false, reason: 'The answer is later than the employer field maximum.' };
  return { valid: true };
}

export function validateJunkieFieldConstraints(input: {
  value: string;
  constraints?: JunkieFieldConstraints;
}): JunkieConstraintValidation {
  const constraints = input.constraints ?? {};
  const value = input.value;
  const type = (constraints.type ?? '').toLowerCase();

  if (typeof constraints.minLength === 'number' && Number.isInteger(constraints.minLength) &&
      constraints.minLength >= 0 && value.length < constraints.minLength) {
    return { valid: false, reason: 'The answer is shorter than the employer field minimum length.' };
  }
  if (typeof constraints.maxLength === 'number' && Number.isInteger(constraints.maxLength) &&
      constraints.maxLength >= 0 && value.length > constraints.maxLength) {
    return { valid: false, reason: 'The answer exceeds the employer field character limit. Maxer did not truncate it.' };
  }

  if (['date', 'month', 'week', 'time', 'datetime-local'].includes(type)) {
    return validateTemporalBounds(type, value, constraints.min, constraints.max);
  }

  if (!['number', 'range', 'spinbutton'].includes(type)) return { valid: true };
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value.trim())) {
    return { valid: false, reason: 'The answer must use the numeric format accepted by this employer field.' };
  }
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return { valid: false, reason: 'The answer is not a finite number.' };

  const min = finiteConstraint(constraints.min);
  const max = finiteConstraint(constraints.max);
  if (min !== null && numericValue < min) return { valid: false, reason: 'The answer is below the employer field minimum.' };
  if (max !== null && numericValue > max) return { valid: false, reason: 'The answer is above the employer field maximum.' };

  const rawStep = constraints.step === undefined || constraints.step === ''
    ? ['number', 'range'].includes(type) ? 1 : 'any'
    : constraints.step;
  if (rawStep !== 'any') {
    const parsedStep = finiteConstraint(rawStep);
    const step = parsedStep !== null && parsedStep > 0
      ? parsedStep
      : ['number', 'range'].includes(type) ? 1 : null;
    if (step !== null) {
      const base = min ?? finiteConstraint(constraints.stepBase) ?? 0;
      const quotient = (numericValue - base) / step;
      const nearest = Math.round(quotient);
      const tolerance = 1e-9 * Math.max(1, Math.abs(quotient));
      if (Math.abs(quotient - nearest) > tolerance) {
        return { valid: false, reason: 'The answer does not match the employer field increment.' };
      }
    }
  }

  return { valid: true };
}
