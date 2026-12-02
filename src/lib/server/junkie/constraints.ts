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

function isoWeekMonday(year: number, week: number): number | null {
  if (!Number.isInteger(year) || year < 1 || !Number.isInteger(week) || week < 1 || week > 53) return null;
  const januaryFourthDate = new Date(0);
  januaryFourthDate.setUTCFullYear(year, 0, 4);
  januaryFourthDate.setUTCHours(0, 0, 0, 0);
  const januaryFourth = januaryFourthDate.getTime();
  const mondayOffset = (new Date(januaryFourth).getUTCDay() + 6) % 7;
  const monday = januaryFourth - mondayOffset * 86_400_000 + (week - 1) * 7 * 86_400_000;
  const candidate = new Date(monday);
  const thursday = new Date(monday + 3 * 86_400_000);
  const isoYear = thursday.getUTCFullYear();
  return isoYear === year && Number.isFinite(candidate.getTime()) ? monday : null;
}

function temporalDateValue(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return date.toISOString().slice(0, 10) === value ? date.getTime() / 86_400_000 : null;
}

function temporalStepValue(type: string, value: string): number | null {
  if (type === 'date') {
    return temporalDateValue(value);
  }
  if (type === 'month') {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
    return match ? Number(match[1]) * 12 + Number(match[2]) - 1 : null;
  }
  if (type === 'week') {
    const match = /^(\d{4})-W(\d{2})$/.exec(value);
    if (!match) return null;
    const monday = isoWeekMonday(Number(match[1]), Number(match[2]));
    return monday === null ? null : (monday - Date.UTC(1969, 11, 29)) / 604_800_000;
  }
  if (type === 'time') {
    const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value);
    if (!match) return null;
    return Number(match[1]) * 3600 + Number(match[2]) * 60 +
      Number(match[3] ?? 0) + Number('0.' + (match[4] ?? '0'));
  }
  if (type === 'datetime-local') {
    const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/.exec(value);
    const datePart = match?.[1];
    const timePart = match?.[2];
    if (!datePart || !timePart) return null;
    const date = temporalDateValue(datePart);
    const time = temporalStepValue('time', timePart);
    return date === null || time === null ? null : date * 86_400 + time;
  }
  return null;
}

function validateTemporalStep(
  type: string,
  value: string,
  min: string | number | undefined,
  step: string | number | undefined,
  stepBase: string | number | undefined
): JunkieConstraintValidation {
  if (step === 'any') return { valid: true };
  const valueNumber = temporalStepValue(type, value);
  if (valueNumber === null) return { valid: false, reason: 'The answer does not match the employer field date or time format.' };
  const minValue = typeof min === 'string' ? temporalStepValue(type, min) : null;
  const explicitBase = typeof stepBase === 'string' ? temporalStepValue(type, stepBase) : finiteConstraint(stepBase);
  const base = minValue ?? explicitBase ?? (type === 'month' ? 1970 * 12 : 0);
  const defaultStep = type === 'time' || type === 'datetime-local' ? 60 : 1;
  const parsedStep = finiteConstraint(step);
  const stepValue = step === undefined || step === '' || parsedStep === null || parsedStep <= 0
    ? defaultStep
    : parsedStep;
  const quotient = (valueNumber - base) / stepValue;
  const nearest = Math.round(quotient);
  const tolerance = 1e-9 * Math.max(1, Math.abs(quotient));
  return Math.abs(quotient - nearest) <= tolerance
    ? { valid: true }
    : { valid: false, reason: 'The answer does not match the employer field date or time increment.' };
}

function validateTemporalBounds(
  type: string,
  value: string,
  min: string | number | undefined,
  max: string | number | undefined,
  step: string | number | undefined,
  stepBase: string | number | undefined
): JunkieConstraintValidation {
  const lower = typeof min === 'string' ? min : String(min ?? '');
  const upper = typeof max === 'string' ? max : String(max ?? '');
  const format = type === 'month' ? /^\d{4}-\d{2}$/ :
    type === 'week' ? /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/ :
      type === 'time' ? /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/ :
        type === 'datetime-local' ? /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/ :
          /^\d{4}-\d{2}-\d{2}$/;
  if (!format.test(value) || temporalStepValue(type, value) === null) {
    return { valid: false, reason: 'The answer does not match the employer field date or time format.' };
  }
  const validLower = lower && format.test(lower);
  const validUpper = upper && format.test(upper);
  const wrapsMidnight = type === 'time' && Boolean(validLower && validUpper && lower > upper);
  if (wrapsMidnight) {
    if (value > upper && value < lower) {
      return { valid: false, reason: 'The answer is outside the employer field time range.' };
    }
  } else {
    if (validLower && value < lower) return { valid: false, reason: 'The answer is earlier than the employer field minimum.' };
    if (validUpper && value > upper) return { valid: false, reason: 'The answer is later than the employer field maximum.' };
  }
  return validateTemporalStep(type, value, min, step, stepBase);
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
    return validateTemporalBounds(
      type,
      value,
      constraints.min,
      constraints.max,
      constraints.step,
      constraints.stepBase
    );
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
