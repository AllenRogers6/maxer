export interface HourlyPayRange {
  minCents: number;
  maxCents: number;
}

const hourlyRangePattern = /(?:^|[^\w])\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)\s*(?:-|–|—|\bto\b)\s*\$?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)\s*(?:\/\s*(?:hr|hour)|per\s+hour|an\s+hour|hourly)\b/i;

export function parseHourlyPayRange(value: string): HourlyPayRange | null {
  const match = hourlyRangePattern.exec(value);
  if (!match?.[1] || !match[2]) return null;

  const minimum = Number(match[1].replaceAll(',', ''));
  const maximum = Number(match[2].replaceAll(',', ''));
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) return null;
  if (minimum < 0 || maximum < minimum || maximum > 1000) return null;

  return {
    minCents: Math.round(minimum * 100),
    maxCents: Math.round(maximum * 100)
  };
}
