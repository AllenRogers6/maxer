import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode
} from 'libphonenumber-js/max';

export interface InternationalCountryOption {
  code: CountryCode;
  name: string;
  callingCode: string;
}

export interface InternationalPhoneResult {
  e164: string;
  nationalNumber: string;
  extension: string;
  country: CountryCode | null;
  callingCode: string;
  possible: boolean;
  valid: boolean;
}

export function listInternationalCountries(locale = 'en'): InternationalCountryOption[] {
  let names: Intl.DisplayNames;
  try { names = new Intl.DisplayNames([locale], { type: 'region' }); }
  catch { names = new Intl.DisplayNames(['en'], { type: 'region' }); }
  return getCountries().map((code) => ({
    code,
    name: names.of(code) ?? code,
    callingCode: getCountryCallingCode(code)
  })).sort((left, right) => left.name.localeCompare(right.name, locale));
}

export function parseInternationalProfilePhone(
  value: string,
  selectedCallingCode?: string | null
): InternationalPhoneResult | null {
  const source = value.trim();
  const callingCode = (selectedCallingCode ?? '').replace(/\D/g, '');
  if (!source || source.length > 80 ||
      (selectedCallingCode && !/^\d{1,4}$/.test(callingCode))) return null;
  const normalized = source.startsWith('00') ? '+' + source.slice(2) : source;
  let parsed;
  try {
    parsed = parsePhoneNumberFromString(normalized, {
      ...(normalized.startsWith('+') ? {} : callingCode ? { defaultCallingCode: callingCode } : {}),
      extract: false
    });
  } catch {
    return null;
  }
  if (!parsed || !parsed.isPossible() || (callingCode && parsed.countryCallingCode !== callingCode)) return null;
  const extension = parsed.ext ?? '';
  if (extension.length > 10) return null;
  return {
    e164: parsed.number,
    nationalNumber: parsed.nationalNumber,
    extension,
    country: parsed.country ?? null,
    callingCode: parsed.countryCallingCode,
    possible: parsed.isPossible(),
    valid: parsed.isValid()
  };
}

export function validateInternationalProfilePhone(
  value: string,
  selectedCallingCode?: string | null
): InternationalPhoneResult | null {
  const parsed = parseInternationalProfilePhone(value, selectedCallingCode);
  return parsed?.valid ? parsed : null;
}
