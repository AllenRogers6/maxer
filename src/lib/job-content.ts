const ENTITY_MAP: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', bull: '•', copy: '©', reg: '®',
  trade: '™', hellip: '…', middot: '·', pound: '£', euro: '€'
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z][a-z0-9]+);/gi, (entity, token: string) => {
    if (token[0] !== '#') return ENTITY_MAP[token.toLowerCase()] ?? entity;
    const numeric = token[1]?.toLowerCase() === 'x'
      ? Number.parseInt(token.slice(2), 16)
      : Number.parseInt(token.slice(1), 10);
    return Number.isInteger(numeric) && numeric > 0 && numeric <= 0x10ffff &&
      !(numeric >= 0xd800 && numeric <= 0xdfff)
      ? String.fromCodePoint(numeric)
      : '';
  });
}

function decodeRepeatedEntities(value: string): string {
  let result = value;
  for (let index = 0; index < 3; index += 1) {
    const decoded = decodeEntities(result);
    if (decoded === result) break;
    result = decoded;
  }
  return result;
}

export function normalizeJobDescription(input: string | null | undefined): string | null {
  if (!input?.trim()) return null;
  let value = input
    .replace(/^\s*\*{1,2}\s*job description\s*\*{1,2}\s*/i, '')
    .replace(/\\(?=<\/?[a-z][^>]*>)/gi, '')
    .replace(/\\([\\])/g, '$1')
    .replace(/\\([<>{}\[\]])/g, '$1')
    .replace(/\r\n?/g, '\n');

  value = decodeRepeatedEntities(value);
  value = value
    .replace(/<!--[^]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg)\b[^>]*>[^]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\b[^>]*\/?\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/(?:li)\s*>/gi, '\n')
    .replace(/<h[1-6]\b[^>]*>/gi, '\n\n')
    .replace(/<\/(?:h[1-6])\s*>/gi, '\n\n')
    .replace(/<(?:p|div|section|article|header|footer|ul|ol|table|tr)\b[^>]*>/gi, '\n\n')
    .replace(/<\/(?:p|div|section|article|header|footer|ul|ol|table|tr)\s*>/gi, '\n\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\\?\[([^\]]+)\]\((?:https?:\/\/)[^)]+\)/g, '$1');

  value = decodeRepeatedEntities(value)
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, '')
    .replace(/[ \t\f\v]+/g, ' ')
    .split('\n')
    .map((line) => line.replace(/^[ \t]+|[ \t]+$/g, ''))
    .filter((line) => !/^[•·.\-_–—]+$/.test(line))
    .join('\n')
    .replace(/(\n•[^\n]*)\n{2,}(?=• )/g, '$1\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return value || null;
}

export interface ParsedJobRequirements {
  required: string[];
  preferred: string[];
  responsibilities: string[];
  benefits: string[];
  compensation: string[];
  experience: string[];
  education: string[];
  certifications: string[];
  skills: string[];
}

type RequirementSection = keyof ParsedJobRequirements | 'general' | 'ignore';

const SECTION_HEADINGS: Array<{ pattern: RegExp; section: RequirementSection }> = [
  {
    pattern: /^(?:required(?: qualifications| skills)?|minimum qualifications|basic qualifications|what makes you a great fit|what you bring|what you(?:'|’)ll need(?: to succeed)?|what we(?:'|’)re looking for|who you are|qualifications|requirements)$/i,
    section: 'required'
  },
  {
    pattern: /^(?:preferred(?: qualifications| skills)?|desired(?: qualifications)?|nice to have|bonus points|additional qualifications|what sets you apart)$/i,
    section: 'preferred'
  },
  {
    pattern: /^(?:responsibilities|what you(?:'|’)ll do|what you(?:'|’)ll be doing|duties|the role|your impact)$/i,
    section: 'responsibilities'
  },
  {
    pattern: /^(?:benefits|perks|what we offer|total rewards|why you(?:'|’)ll thrive(?: at .*)?|why work here)$/i,
    section: 'benefits'
  },
  {
    pattern: /^(?:compensation(?: and rewards| & rewards)?|salary|pay|pay range)$/i,
    section: 'compensation'
  },
  { pattern: /^experience(?: and| &) education$/i, section: 'experience' },
  { pattern: /^education$/i, section: 'education' },
  { pattern: /^(?:certifications?|licenses?|credentials)$/i, section: 'certifications' },
  { pattern: /^(?:skills|skills(?: and| &) credentials|technical skills)$/i, section: 'skills' },
  {
    pattern: /^(?:overview|about(?: us| the company| the role| grafana labs)?|company overview|company profile|who we are|the company|the opportunity|introduction|role overview|equal opportunity(?: employer)?|equal employment opportunity|eeo statement|our culture|company culture)$/i,
    section: 'ignore'
  }
];

const REQUIREMENT_SIGNAL = /\b(required|must have|minimum|at least|years? of experience|degree|diploma|GED|certification|certified|license|licence|proficiency|proficient|familiarity|knowledge of|ability to|able to|must be able|eligible to|work authorization|clearance|valid driver)\b/i;
const PREFERRED_LOCATION_SIGNAL = /^(?:ideally|preferably)\s+(?:located|based|situated)\b/i;
const EXPERIENCE_SIGNAL = /\b(?:\d+\+?\s*(?:-|to)?\s*\d*\s*years?|one|two|three|four|five|six|seven|eight|nine|ten)\b[^\n]{0,100}\bexperience\b/i;
const EDUCATION_SIGNAL = /\b(?:high school|GED|associate(?:'s)?|bachelor(?:'s)?|master(?:'s)?|doctoral|Ph\.?D\.?|degree|diploma)\b/i;
const CERTIFICATION_SIGNAL = /\b(?:certif(?:ication|ied)|license|licence|CISSP|Security\+|AWS Certified|PMP|CPA|RN|LPN|CDL)\b/i;
const SKILL_SIGNAL = /\b(?:Python|JavaScript|TypeScript|Java|C\+\+|Go|SQL|Excel|Kubernetes|AWS|Azure|GCP|Salesforce|Linux|networking|customer service|project management|communication|troubleshooting|machine learning|data analysis|leadership|collaboration|technical pre-sales|observability|monitoring)\b/i;

function isBulletLine(line: string): boolean {
  return /^\s*(?:[•·▪◦‣*+]|[-–—]|\d+[.)])\s+/.test(line);
}

function normalizeHeading(line: string): string {
  return line
    .trim()
    .replace(/^#{1,6}\s*/, '')
    .replace(/^(?:\*\*|__)(.*?)(?:\*\*|__)$/, '$1')
    .replace(/^(?:\*|_)(.*?)(?:\*|_)$/, '$1')
    .replace(/[:：]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanRequirementLine(line: string): string {
  return line
    .replace(/^\s*(?:[•·▪◦‣*+]|[-–—]|\d+[.)])\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function addUnique(target: string[], value: string): void {
  if (value && !target.some((entry) => entry.toLowerCase() === value.toLowerCase())) target.push(value);
}

export function parseJobRequirements(description: string | null | undefined): ParsedJobRequirements {
  const result: ParsedJobRequirements = {
    required: [], preferred: [], responsibilities: [], benefits: [], compensation: [],
    experience: [], education: [], certifications: [], skills: []
  };
  const normalized = normalizeJobDescription(description);
  if (!normalized) return result;

  let section: RequirementSection = 'general';
  const lines = normalized.split('\n');
  for (const rawLine of lines) {
    const headingText = normalizeHeading(rawLine);
    if (!headingText) continue;

    const heading = SECTION_HEADINGS.find((item) => item.pattern.test(headingText));
    if (heading) {
      section = heading.section;
      continue;
    }
    if (/^(?:other information|additional information|company information|equal opportunities?)$/i.test(headingText)) {
      section = 'ignore';
      continue;
    }

    const bullet = isBulletLine(rawLine);
    const line = cleanRequirementLine(rawLine);
    if (!line) continue;

    const isShort = line.length <= 480;
    const isQualificationSection = section === 'required' || section === 'preferred' ||
      section === 'experience' || section === 'education' || section === 'certifications' || section === 'skills';

    if (section === 'required' && isShort && (bullet || REQUIREMENT_SIGNAL.test(line))) {
      addUnique(PREFERRED_LOCATION_SIGNAL.test(line) ? result.preferred : result.required, line);
    } else if (section === 'preferred' && isShort && (bullet || REQUIREMENT_SIGNAL.test(line))) {
      addUnique(result.preferred, line);
    } else if (section === 'responsibilities' && isShort && (bullet || line.length <= 320)) {
      addUnique(result.responsibilities, line);
    } else if (section === 'benefits' && isShort && (bullet || line.length <= 320)) {
      addUnique(result.benefits, line);
    } else if (section === 'compensation' && isShort && (bullet || line.length <= 320)) {
      addUnique(result.compensation, line);
    } else if (section === 'skills' && bullet && line.length <= 360) {
      addUnique(result.skills, line);
    } else if (section === 'experience' && isShort && (bullet || EXPERIENCE_SIGNAL.test(line))) {
      addUnique(result.experience, line);
    } else if (section === 'education' && isShort && (bullet || EDUCATION_SIGNAL.test(line))) {
      addUnique(result.education, line);
    } else if (section === 'certifications' && isShort && (bullet || CERTIFICATION_SIGNAL.test(line))) {
      addUnique(result.certifications, line);
    }

    if (!isQualificationSection && section !== 'general') continue;
    if (section === 'general' && !bullet) continue;

    if (EXPERIENCE_SIGNAL.test(line)) addUnique(result.experience, line);
    if (EDUCATION_SIGNAL.test(line)) addUnique(result.education, line);
    if (CERTIFICATION_SIGNAL.test(line)) addUnique(result.certifications, line);

    if (SKILL_SIGNAL.test(line) && (bullet || section === 'skills') && line.length <= 360) {
      addUnique(result.skills, line);
    }
    if (section === 'general' && REQUIREMENT_SIGNAL.test(line) && line.length <= 480) {
      addUnique(result.required, line);
    }
  }

  for (const key of ['required', 'preferred', 'responsibilities', 'benefits', 'compensation', 'experience', 'education', 'certifications', 'skills'] as const) {
    result[key] = result[key].slice(0, 18);
  }
  return result;
}
