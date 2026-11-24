import { describe, expect, it } from 'vitest';
import {
  listInternationalCountries,
  parseInternationalProfilePhone,
  parsePhoneExtension,
  phoneNumberWithoutExtension,
  validateInternationalProfilePhone
} from './international-profile.js';

describe('international profile data', () => {
  it('exposes the complete supported ISO calling-code country catalog', () => {
    const countries = listInternationalCountries('en');
    expect(countries).toHaveLength(249);
    expect(countries.find((item) => item.code === 'AQ')).toMatchObject({ code: 'AQ', name: 'Antarctica', callingCode: null, phoneSupported: false });
    expect(countries.find((item) => item.code === 'US')).toMatchObject({ code: 'US', name: 'United States', callingCode: '1' });
    expect(countries.find((item) => item.code === 'GB')).toMatchObject({ code: 'GB', name: 'United Kingdom', callingCode: '44' });
  });

  it('localizes country labels using CLDR display names', () => {
    expect(listInternationalCountries('es').find((item) => item.code === 'DE')?.name).toBe('Alemania');
  });
});

describe('comprehensive international telephone parsing', () => {
  it('normalizes valid national and international input to E.164', () => {
    expect(parseInternationalProfilePhone('(213) 373-4253', '1', 'US')).toMatchObject({
      e164: '+12133734253', nationalNumber: '2133734253', callingCode: '1', possible: true
    });
    expect(parseInternationalProfilePhone('0044 20 7031 3000', '44')).toMatchObject({
      e164: '+442070313000', nationalNumber: '2070313000', callingCode: '44'
    });
  });

  it('rejects a selected calling-code mismatch and impossible numbers', () => {
    expect(parseInternationalProfilePhone('+44 20 7031 3000', '1')).toBeNull();
    expect(parseInternationalProfilePhone('+44 20 7031 3000', '44', 'US')).toBeNull();
    expect(parseInternationalProfilePhone('+1 123', '1')).toBeNull();
    expect(parseInternationalProfilePhone('not a phone number', '1')).toBeNull();
  });

  it('keeps extensions outside the E.164 number and enforces extension limits', () => {
    expect(parseInternationalProfilePhone('+1 213 373 4253 ext 42', '1')).toMatchObject({
      e164: '+12133734253', extension: '42'
    });
    expect(parseInternationalProfilePhone('+1 213 373 4253 x 12345678901', '1')).toBeNull();
  });

  it('extracts phone extensions without losing compact forms or masking oversized extensions', () => {
    expect(parsePhoneExtension('6125550123x9')).toBe('9');
    expect(parsePhoneExtension('+1 612-555-0123 ext. 42')).toBe('42');
    expect(parsePhoneExtension('6125550123 x 12345678901')).toBe('12345678901');
    expect(phoneNumberWithoutExtension('6125550123x9')).toBe('6125550123');
    expect(phoneNumberWithoutExtension('+1 612-555-0123 extension 42')).toBe('+1 612-555-0123');
  });

  it('separates possible-format checks from strict numbering-plan validation', () => {
    const possible = parseInternationalProfilePhone('+1 213 373 4253', '1');
    expect(possible?.possible).toBe(true);
    expect(validateInternationalProfilePhone('+1 213 373 4253', '1')?.valid).toBe(true);
    expect(validateInternationalProfilePhone('+1 123', '1')).toBeNull();
  });
});
