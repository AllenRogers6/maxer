import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode
} from 'libphonenumber-js/max';

const ISO_3166_ALPHA2_CODES = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');

export interface InternationalCountryOption {
  code: string;
  name: string;
  callingCode: string | null;
  phoneSupported: boolean;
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
  const phoneRegions = new Set<string>(getCountries());
  return ISO_3166_ALPHA2_CODES.map((code) => {
    let callingCode: string | null = null;
    if (phoneRegions.has(code)) {
      try { callingCode = getCountryCallingCode(code as CountryCode); } catch { callingCode = null; }
    }
    return { code, name: names.of(code) ?? code, callingCode, phoneSupported: callingCode !== null };
  }).sort((left, right) => left.name.localeCompare(right.name, locale));
}

export function parseInternationalProfilePhone(
  value: string,
  selectedCallingCode?: string | null,
  selectedCountry?: CountryCode | null
): InternationalPhoneResult | null {
  const source = value.trim();
  const callingCode = (selectedCallingCode ?? '').replace(/\D/g, '');
  if (!source || source.length > 80 ||
      (selectedCallingCode && !/^\d{1,4}$/.test(callingCode))) return null;
  const normalized = source.startsWith('00') ? '+' + source.slice(2) : source;
  let parsed;
  try {
    parsed = parsePhoneNumberFromString(normalized, {
      ...(normalized.startsWith('+') ? {} : selectedCountry ? { defaultCountry: selectedCountry } : callingCode ? { defaultCallingCode: callingCode } : {}),
      extract: false
    });
  } catch {
    return null;
  }
  if (!parsed || !parsed.isPossible() || (callingCode && parsed.countryCallingCode !== callingCode) ||
      (selectedCountry && parsed.country && parsed.country !== selectedCountry)) return null;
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
  selectedCallingCode?: string | null,
  selectedCountry?: CountryCode | null
): InternationalPhoneResult | null {
  const parsed = parseInternationalProfilePhone(value, selectedCallingCode, selectedCountry);
  return parsed?.valid ? parsed : null;
}
const PHONE_EXTENSION_SUFFIX = /(?:\bext(?:ension)?\.?\s*|(?:\s|[,;])x\s*|#\s*)(\d{1,10})\s*$/i;

export function parsePhoneExtension(value: string): string {
  if (!value || value.length > 160) return '';
  return PHONE_EXTENSION_SUFFIX.exec(value)?.[1] ?? '';
}

export function phoneNumberWithoutExtension(value: string): string {
  if (!value || value.length > 160) return '';
  return value.replace(PHONE_EXTENSION_SUFFIX, '').trim();
}
