import { normalizeJunkieText } from './normalize.js';
import type {
  JunkieAnswerFormat,
  JunkieCardinality,
  JunkieQuestionAnalysis,
  JunkieQuestionIntent,
  JunkieQuestionKind,
  JunkieRiskLevel,
  JunkieProfileField
} from './types.js';

interface IntentRule {
  intent: JunkieQuestionIntent;
  risk: JunkieRiskLevel;
  signal: string;
  patterns: readonly RegExp[];
}

const RULES: readonly IntentRule[] = [
  {
    intent: 'work-eligibility',
    risk: 'sensitive',
    signal: 'legal-work-eligibility',
    patterns: [
      /\b(?:authori[sz]ed|eligible|legally permitted|work permit|visa|sponsor(?:ship)?)\b/i,
      /\b(?:work|employment|job|role|country|immigration|employer|sponsor)\b/i
    ]
  },
  {
    intent: 'self-identification',
    risk: 'sensitive',
    signal: 'protected-demographic-information',
    patterns: [/\b(?:race|ethnicity|hispanic|latino|gender|sex|pronouns?|veteran|military|disability|disabled|religion|sexual orientation|eeoc|self identification)\b/i]
  },
  {
    intent: 'compensation',
    risk: 'sensitive',
    signal: 'compensation-information',
    patterns: [/\b(?:salary|compensation|pay|wage|hourly rate|bonus|remuneration)\b/i]
  },
  {
    intent: 'health-accommodation',
    risk: 'sensitive',
    signal: 'health-or-accommodation-information',
    patterns: [/\b(?:medical|health condition|disorder|diagnosis|medication|accommodation|disability|drug test|pregnan(?:t|cy))\b/i]
  },
  {
    intent: 'consent-attestation',
    risk: 'sensitive',
    signal: 'consent-or-legal-attestation',
    patterns: [/\b(?:consent|agree|acknowledge|attest|certify|authorize|authorise|signature|terms and conditions|privacy policy|electronic signature)\b/i]
  },
  {
    intent: 'background-screening',
    risk: 'sensitive',
    signal: 'background-or-identity-screening',
    patterns: [/\b(?:background check|criminal record|criminal history|conviction|credit check|security clearance|social security|ssn|passport number|driver.?s license)\b/i]
  },
  {
    intent: 'relocation',
    risk: 'high',
    signal: 'relocation-preference',
    patterns: [/\b(?:relocat(?:e|ion)|move to another (?:city|state|country)|willing to move)\b/i]
  },
  {
    intent: 'travel',
    risk: 'high',
    signal: 'travel-requirement',
    patterns: [/\b(?:travel|traveling|travelling|overnight trips|business trips|percentage of time)\b/i]
  },
  {
    intent: 'work-location',
    risk: 'high',
    signal: 'target-work-location',
    patterns: [
      /\b(?:where|which|what)\b/i,
      /\b(?:work|working|office|job|role|position|employment|preferred|prefer|target|intended|anticipated|desired)\b/i,
      /\b(?:city|state|province|country|location|office|site|region|where|workplace)\b/i
    ]
  },
  {
    intent: 'work-mode',
    risk: 'medium',
    signal: 'work-arrangement',
    patterns: [/\b(?:remote|hybrid|onsite|on site|in office|work from home|working arrangement|work arrangement)\b/i]
  },
  {
    intent: 'availability',
    risk: 'medium',
    signal: 'availability-or-notice-period',
    patterns: [/\b(?:availability|available|notice period|when can you start|earliest start|start working)\b/i]
  },
  {
    intent: 'start-date',
    risk: 'medium',
    signal: 'start-date',
    patterns: [/\b(?:start date|date you can start|available to start|commencement date)\b/i]
  },
  {
    intent: 'references',
    risk: 'high',
    signal: 'reference-contact',
    patterns: [/\b(?:references?|referees?|professional contact|reference contact)\b/i]
  },
  {
    intent: 'certifications',
    risk: 'medium',
    signal: 'certification-or-license',
    patterns: [/\b(?:certifications?|certificates?|licenses?|licences|credentials)\b/i]
  },
  {
    intent: 'skills',
    risk: 'medium',
    signal: 'skills-or-technologies',
    patterns: [/\b(?:skills?|technologies|technology stack|programming languages|frameworks|tools and platforms|technical strengths)\b/i]
  },
  {
    intent: 'education',
    risk: 'medium',
    signal: 'education-history',
    patterns: [/\b(?:education|degree|university|college|school|institution|graduation|field of study|qualification|academic)\b/i]
  },
  {
    intent: 'employment-history',
    risk: 'medium',
    signal: 'employment-history',
    patterns: [/\b(?:employment|employer|company|job title|position held|work history|professional experience|career history|responsibilities)\b/i]
  },
  {
    intent: 'experience-duration',
    risk: 'medium',
    signal: 'experience-duration',
    patterns: [
      /\b(?:years?|months?)\b/i,
      /\b(?:experience|experienced|worked|professional|industry|relevant)\b/i
    ]
  },
  {
    intent: 'personal-contact',
    risk: 'low',
    signal: 'personal-contact',
    patterns: [/\b(?:first name|middle name|last name|family name|given name|full name|surname|email|telephone|phone|mobile|linkedin|github|portfolio|personal website|postal code|zip code|country of residence|current city|current state|current location|residential city|home address)\b/i]
  }
];

const SENSITIVE_TERMS = /\b(?:password|one time code|verification code|authenticator code|credit card|card number|bank account|routing number|date of birth|birth date|how old are you|\bage\b|dob|social security|ssn|passport number|driver.?s license|sponsorship|visa|work permit|eligible to work|legally permitted to work|immigration|citizenship|nationality|race|ethnicity|gender|sexual orientation|religion|medical|health condition|criminal record|background check|salary|compensation|desired pay|attestation|consent|signature|accommodation|work authorization|authorized to work|authorised to work|visa sponsorship|security clearance)\b/i;

interface AnalysisOptions {
  multiple?: boolean;
  profileField?: JunkieProfileField | null;
  inputType?: string;
}

function answerFormat(kind: JunkieQuestionKind, options: AnalysisOptions): JunkieAnswerFormat {
  switch (kind) {
    case 'long-text': return 'long-text';
    case 'email': return 'email';
    case 'url': return 'url';
    case 'telephone': return 'telephone';
    case 'date':
      return options.inputType === 'month' ? 'date-month' :
        options.inputType === 'week' ? 'date-week' :
          options.inputType === 'time' ? 'time' :
            options.inputType === 'datetime-local' ? 'datetime-local' : 'date';
    case 'number': return 'number';
    case 'single-choice': return 'single-choice';
    case 'multi-select': return 'multi-select';
    case 'checkbox': return options.multiple ? 'multi-select' : 'boolean';
    case 'file': return 'file';
    case 'short-text': return 'text';
    default: return 'unknown';
  }
}

function cardinality(kind: JunkieQuestionKind, options: AnalysisOptions): JunkieCardinality {
  if (kind === 'single-choice' || kind === 'date' || kind === 'number' || kind === 'email' ||
      kind === 'url' || kind === 'telephone' || kind === 'short-text' || kind === 'long-text') return 'one';
  if (kind === 'multi-select' || kind === 'checkbox' && options.multiple) return 'many';
  if (kind === 'checkbox') return 'boolean';
  return 'unknown';
}

export function analyzeJunkieQuestion(
  promptValue: string,
  kind: JunkieQuestionKind,
  options: AnalysisOptions = {}
): JunkieQuestionAnalysis {
  const prompt = normalizeJunkieText(promptValue).slice(0, 1200);
  const matched = RULES.filter((rule) => rule.patterns.every((pattern) => pattern.test(prompt)));
  const selected = matched[0];
  const sensitive = SENSITIVE_TERMS.test(prompt) || matched.some((rule) => rule.risk === 'sensitive');
  let intent: JunkieQuestionIntent = selected?.intent ?? 'unknown';
  let risk: JunkieRiskLevel = selected?.risk ?? 'low';
  const signals = matched.map((rule) => rule.signal);

  if (sensitive && !matched.some((rule) => rule.risk === 'sensitive')) {
    risk = 'sensitive';
    signals.push('sensitive-language');
  }
  if (!selected && options.profileField) {
    intent = 'personal-contact';
    risk = 'low';
    signals.push('confirmed-profile-field-inference');
  } else if (!selected && (
    kind === 'long-text' ||
    /\b(?:why|how|describe|explain|tell us|share an example|walk us through|what would you)\b/i.test(prompt)
  )) {
    intent = 'application-screening';
    risk = 'medium';
    signals.push('open-ended-screening');
  }
  const confidence = selected ? (selected.patterns.length > 1 ? 92 : 78) :
    intent === 'personal-contact' ? 82 :
      intent === 'application-screening' ? 72 : sensitive ? 90 : 0;
  const format = answerFormat(kind, options);
  return {
    intent,
    risk,
    answerFormat: format,
    cardinality: cardinality(kind, options),
    confidence,
    signals: [...new Set(signals)],
    requiresReview: risk !== 'low' || intent === 'unknown' || intent === 'application-screening'
  };
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isValidIsoTime(value: string): boolean {
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value);
  return Boolean(match && Number(match[1]) <= 23 && Number(match[2]) <= 59 && Number(match[3] ?? 0) <= 59);
}

function isValidIsoWeek(value: string): boolean {
  const match = /^(\d{4})-W(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (year < 1) return false;
  const firstDay = new Date(Date.UTC(year, 0, 1)).getUTCDay();
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return week >= 1 && week <= (firstDay === 4 || (firstDay === 3 && leap) ? 53 : 52);
}

export function validateJunkieAnswerFormat(format: JunkieAnswerFormat, value: string): {
  valid: boolean;
  reason?: string;
} {
  const candidate = value.trim();
  if (!candidate) return { valid: false, reason: 'The answer is empty.' };
  if (candidate.length > 8192) return { valid: false, reason: 'The answer exceeds the supported size limit.' };
  switch (format) {
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)
        ? { valid: true }
        : { valid: false, reason: 'The answer is not a valid email address.' };
    case 'url': {
      try {
        const url = new URL(candidate);
        return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname) &&
          !url.username && !url.password
          ? { valid: true }
          : { valid: false, reason: 'The answer must be an absolute HTTP or HTTPS URL.' };
      } catch {
        return { valid: false, reason: 'The answer must be an absolute HTTP or HTTPS URL.' };
      }
    }
    case 'telephone': {
      const digits = candidate.replace(/\D/g, '');
      return digits.length >= 7 && digits.length <= 20
        ? { valid: true }
        : { valid: false, reason: 'The answer does not contain a valid telephone number.' };
    }
    case 'number':
      return /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(candidate)
        ? { valid: true }
        : { valid: false, reason: 'The answer must be a numeric value.' };
    case 'date':
      return isValidIsoDate(candidate)
        ? { valid: true }
        : { valid: false, reason: 'The answer must be a valid YYYY-MM-DD calendar date.' };
    case 'date-month':
      return /^\d{4}-(?:0[1-9]|1[0-2])$/.test(candidate)
        ? { valid: true }
        : { valid: false, reason: 'The answer must use the YYYY-MM month format.' };
    case 'date-week':
      return isValidIsoWeek(candidate)
        ? { valid: true }
        : { valid: false, reason: 'The answer must use a valid ISO week in YYYY-Www format.' };
    case 'time':
      return isValidIsoTime(candidate)
        ? { valid: true }
        : { valid: false, reason: 'The answer must use a valid 24-hour time.' };
    case 'datetime-local': {
      const parts = /^(\d{4}-\d{2}-\d{2})T(.+)$/.exec(candidate);
      const datePart = parts?.[1];
      const timePart = parts?.[2];
      return datePart && timePart && isValidIsoDate(datePart) && isValidIsoTime(timePart)
        ? { valid: true }
        : { valid: false, reason: 'The answer must use a valid local date and time.' };
    }
    case 'boolean':
      return /^(?:yes|no|true|false|checked|unchecked|agree|disagree|accept|decline|acknowledge|i agree|i do not agree)$/i.test(candidate)
        ? { valid: true }
        : { valid: false, reason: 'The answer must explicitly represent a supported yes/no or checkbox state.' };
    case 'file':
      return { valid: false, reason: 'File answers must use Maxer’s verified document attachment workflow.' };
    case 'unknown':
      return { valid: false, reason: 'The employer control format is unknown.' };
    default:
      return { valid: true };
  }
}
