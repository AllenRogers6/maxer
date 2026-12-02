export interface ProfileExperienceEntry {
  id: string;
  title: string;
  organization: string;
  startDate: string;
  endDate: string;
  current: boolean;
  details: string[];
}

const DATE_RANGE = /((?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}[-/](?:0?[1-9]|1[0-2])|(?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}|\d{1,2}[/-](?:19|20)\d{2}|present|current|now)\s*(?:-|–|—|to)\s*((?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}[-/](?:0?[1-9]|1[0-2])|(?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}|\d{1,2}[/-](?:19|20)\d{2}|present|current|now)/i;
const BULLET = /^\s*[•●▪◦*-]\s+/;
const ROLE_HEADER_HINT = /\b(?:associate|assistant|manager|director|engineer|designer|developer|coordinator|specialist|analyst|technician|representative|supervisor|intern|administrator|consultant|teacher|nurse|cashier|operator|driver|scientist|instructor|technologist|accountant|recruiter|architect|lead|president|owner|founder|executive|clerk|agent|advisor|officer|barista|server|cook|chef|mechanic|professor|lecturer|researcher|trainer|writer|editor)\b/i;

function parseHeader(value: string): Pick<ProfileExperienceEntry, 'title' | 'organization' | 'startDate' | 'endDate' | 'current'> {
  const dates = DATE_RANGE.exec(value);
  const heading = dates
    ? (value.slice(0, dates.index) + ' ' + value.slice(dates.index + dates[0].length)).replace(/\(\s*\)/g, '').replace(/[\s,|—–-]+$/g, '').trim()
    : value.trim();
  const parts = heading.split(/\s+(?:-|—|\|)\s+/).map((part) => part.trim()).filter(Boolean);
  const startDate = dates?.[1] ?? '';
  const parsedEnd = dates?.[2] ?? '';
  return {
    title: parts.shift() ?? heading,
    organization: parts.join(' — '),
    startDate,
    endDate: /^(?:present|current|now)$/i.test(parsedEnd) ? '' : parsedEnd,
    current: /^(?:present|current|now)$/i.test(parsedEnd)
  };
}

function entry(id: string, header = 'Experience'): ProfileExperienceEntry {
  return { id, ...parseHeader(header), details: [] };
}

export function parseProfileExperience(value: string): ProfileExperienceEntry[] {
  const sourceLines = value.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter(Boolean);
  if (!sourceLines.length) return [];

  const result: ProfileExperienceEntry[] = [];
  let current: ProfileExperienceEntry | null = null;
  const flush = () => {
    if (current) result.push(current);
    current = null;
  };

  for (let lineIndex = 0; lineIndex < sourceLines.length; lineIndex += 1) {
    const line = sourceLines[lineIndex] ?? '';
    const dates = DATE_RANGE.exec(line);
    const outsideDates = dates
      ? (line.slice(0, dates.index) + ' ' + line.slice(dates.index + dates[0].length)).replace(/[\s,|—–-]+/g, ' ').trim()
      : '';

    if (dates && !outsideDates) {
      current ??= entry('experience-' + result.length);
      current.startDate = dates[1] ?? '';
      const end = dates[2] ?? '';
      current.current = /^(?:present|current|now)$/i.test(end);
      current.endDate = current.current ? '' : end;
      continue;
    }

    if (dates && outsideDates) {
      flush();
      current = { id: 'experience-' + result.length, ...parseHeader(line), details: [] };
      continue;
    }

    if (BULLET.test(line)) {
      current ??= entry('experience-' + result.length);
      current.details.push(line.replace(BULLET, '').trim());
      continue;
    }

    const nextLine = sourceLines[lineIndex + 1];
    const followingLine = sourceLines[lineIndex + 2];
    const dateOnly = (candidate: string | undefined): boolean => {
      if (!candidate) return false;
      const match = DATE_RANGE.exec(candidate);
      return Boolean(match && (candidate.slice(0, match.index) + ' ' + candidate.slice(match.index + match[0].length))
        .replace(/[\s,|—–-]+/g, ' ').trim() === '');
    };
    const nextLineIsDate = dateOnly(nextLine);
    const followingLineIsDate = dateOnly(followingLine);
    const startsSeparateRole = Boolean(
      current && (current.startDate || current.endDate || current.current) &&
      nextLine && ROLE_HEADER_HINT.test(line) && !BULLET.test(nextLine) && !/[.!?;:]$/.test(line) && (nextLineIsDate || followingLineIsDate)
    );
    if (startsSeparateRole) {
      flush();
      current = entry('experience-' + result.length, line);
      continue;
    }

    if (current && (current.startDate || current.endDate || current.current)) {
      current.details.push(line.replace(BULLET, '').trim());
      continue;
    }

    if (!current) {
      current = entry('experience-' + result.length, line);
      continue;
    }

    if (!current.organization && !current.startDate && !current.details.length) {
      current.organization = line;
      continue;
    }

    flush();
    current = entry('experience-' + result.length, line);
  }

  flush();
  return result;
}

export function serializeProfileExperience(entries: ProfileExperienceEntry[]): string {
  return entries.map((item) => {
    const title = item.title.trim();
    const organization = item.organization.trim();
    const end = item.current ? 'Present' : item.endDate.trim();
    const dates = item.startDate.trim() && end ? item.startDate.trim() + ' – ' + end : '';
    const details = item.details.map((line) => line.trim()).filter(Boolean).map((line) =>
      BULLET.test(line) ? line : '• ' + line
    );
    if (!title && !organization && !item.startDate.trim() && !item.endDate.trim() && !details.length) return '';
    const header = [title, organization].filter(Boolean).join(' — ') || 'Experience';
    return [header, dates, ...details].filter(Boolean).join('\n');
  }).filter(Boolean).join('\n\n');
}

export function updateProfileExperienceEntry(
  entries: ProfileExperienceEntry[],
  index: number,
  patch: Partial<Omit<ProfileExperienceEntry, 'id' | 'details'>> & { details?: string[] }
): ProfileExperienceEntry[] {
  if (index < 0 || index >= entries.length) return entries;
  return entries.map((item, currentIndex) =>
    currentIndex === index ? { ...item, ...patch, details: patch.details ?? item.details } : item
  );
}

export function moveProfileExperienceEntry(
  entries: ProfileExperienceEntry[],
  index: number,
  offset: -1 | 1
): ProfileExperienceEntry[] {
  const target = index + offset;
  if (index < 0 || index >= entries.length || target < 0 || target >= entries.length) return entries;
  const next = [...entries];
  const [moving] = next.splice(index, 1);
  if (moving) next.splice(target, 0, moving);
  return next.map((item, position) => ({ ...item, id: 'experience-' + position }));
}
