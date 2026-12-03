export type ProfileCollectionKind = 'projects' | 'volunteer' | 'awards';

export interface ProfileCollectionEntry {
  id: string;
  title: string;
  subtitle: string;
  date: string;
  url: string;
  details: string;
}

const BULLET = /^\s*[•●▪◦*-]\s+/;

const META_PREFIXES: Record<ProfileCollectionKind, { subtitle: string; title: string; limit: number }> = {
  projects: { subtitle: 'Role / context', title: 'Project', limit: 12000 },
  volunteer: { subtitle: 'Organization', title: 'Volunteer role', limit: 8000 },
  awards: { subtitle: 'Issuing organization', title: 'Award or honor', limit: 5000 }
};

export function profileCollectionConfig(kind: ProfileCollectionKind) {
  return META_PREFIXES[kind];
}

export function parseProfileCollection(value: string, kind: ProfileCollectionKind): ProfileCollectionEntry[] {
  const config = META_PREFIXES[kind];
  const blocks = value.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
  return blocks.map((block, index) => {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
    const titleIndex = lines.findIndex((line) => !BULLET.test(line) && !/^(?:role \/ context|organization|issuing organization|date|link):/i.test(line));
    const title = titleIndex >= 0
      ? lines.splice(titleIndex, 1)[0] ?? ''
      : 'Unlabeled ' + config.title.toLowerCase() + ' ' + (index + 1);
    let subtitle = '';
    let date = '';
    let url = '';
    const details: string[] = [];
    for (const line of lines) {
      const subtitleMatch = /^(?:role \/ context|organization|issuing organization):\s*(.*)$/i.exec(line);
      const dateMatch = /^date:\s*(.*)$/i.exec(line);
      const urlMatch = /^link:\s*(.*)$/i.exec(line);
      if (subtitleMatch) subtitle = subtitleMatch[1] ?? '';
      else if (dateMatch) date = dateMatch[1] ?? '';
      else if (urlMatch) url = urlMatch[1] ?? '';
      else details.push(line);
    }
    return { id: kind + '-' + index, title, subtitle, date, url, details: details.join('\n') };
  });
}

export function serializeProfileCollection(entries: ProfileCollectionEntry[], kind: ProfileCollectionKind): string {
  const config = META_PREFIXES[kind];
  return entries.map((entry) => {
    const title = entry.title.trim();
    const subtitle = entry.subtitle.trim();
    const date = entry.date.trim();
    const url = entry.url.trim();
    const details = entry.details.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim())
      .filter(Boolean).map((line) => BULLET.test(line) ? line : '• ' + line);
    if (!title && !subtitle && !date && !url && !details.length) return '';
    return [
      title,
      ...(subtitle ? [config.subtitle + ': ' + subtitle] : []),
      ...(date ? ['Date: ' + date] : []),
      ...(url ? ['Link: ' + url] : []),
      ...details
    ].join('\n');
  }).filter(Boolean).join('\n\n');
}

export function updateProfileCollectionEntry(
  entries: ProfileCollectionEntry[],
  index: number,
  patch: Partial<Omit<ProfileCollectionEntry, 'id'>>
): ProfileCollectionEntry[] {
  if (index < 0 || index >= entries.length) return entries;
  return entries.map((entry, currentIndex) => currentIndex === index ? { ...entry, ...patch } : entry);
}

export function moveProfileCollectionEntry(
  entries: ProfileCollectionEntry[],
  index: number,
  offset: -1 | 1
): ProfileCollectionEntry[] {
  const target = index + offset;
  if (index < 0 || index >= entries.length || target < 0 || target >= entries.length) return entries;
  const next = [...entries];
  const [moving] = next.splice(index, 1);
  if (moving) next.splice(target, 0, moving);
  return next;
}

export function validateProfileCollection(entries: ProfileCollectionEntry[], kind: ProfileCollectionKind): boolean {
  const serialized = serializeProfileCollection(entries, kind);
  if (serialized.length > META_PREFIXES[kind].limit) return false;
  return entries.every((entry) => {
    const hasContent = [entry.title, entry.subtitle, entry.date, entry.url, entry.details].some((value) => value.trim());
    if (!hasContent) return true;
    if (!entry.title.trim()) return false;
    if (!entry.url.trim()) return true;
    try {
      const parsed = new URL(entry.url.trim());
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  });
}
