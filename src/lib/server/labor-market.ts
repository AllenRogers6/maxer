import { parse } from 'parse5';
import { recordSourceHttpHostResponse, waitForSourceHttpHost } from './source-http-cache.js';

export const BLS_OCCUPATIONAL_PROJECTIONS_URL =
  'https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_RESPONSE_BYTES = 3 * 1024 * 1024;

interface HtmlNode {
  nodeName?: string;
  tagName?: string;
  value?: string;
  childNodes?: HtmlNode[];
}

export interface MarketOccupation {
  title: string;
  soc: string;
  annualOpenings: number;
  medianAnnualWage: number | null;
  growthPercent: number | null;
}

export interface NationalMarketDemand {
  occupations: MarketOccupation[];
  sourceUrl: string;
  fetchedAt: string;
  stale: boolean;
  baseYear: 2025;
  endYear: 2035;
}

let cachedSnapshot: NationalMarketDemand | null = null;
let cachedAt = 0;
let inFlight: Promise<NationalMarketDemand> | null = null;

function descendants(node: HtmlNode, predicate: (candidate: HtmlNode) => boolean): HtmlNode[] {
  const found = predicate(node) ? [node] : [];
  for (const child of node.childNodes ?? []) found.push(...descendants(child, predicate));
  return found;
}

function nodeText(node: HtmlNode): string {
  if (node.nodeName === '#text') return node.value ?? '';
  return (node.childNodes ?? []).map(nodeText).join(' ');
}

function rowCells(row: HtmlNode): string[] {
  return (row.childNodes ?? [])
    .filter((node) => node.tagName === 'th' || node.tagName === 'td')
    .map((node) => nodeText(node).replace(/\s+/g, ' ').trim());
}

function numericValue(value: string): number | null {
  const normalized = value.replace(/[$,%\s,]/g, '');
  if (!normalized || normalized === '—' || normalized === '-') return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseBlsOccupationalOpenings(html: string): MarketOccupation[] {
  if (!html || Buffer.byteLength(html, 'utf8') > MAX_RESPONSE_BYTES) {
    throw new Error('BLS occupational projection data is empty or exceeds the response limit.');
  }

  const document = parse(html) as unknown as HtmlNode;
  const tables = descendants(document, (node) => node.tagName === 'table');
  for (const table of tables) {
    const rows = descendants(table, (node) => node.tagName === 'tr');
    const headerIndex = rows.findIndex((row) => {
      const cells = rowCells(row).map((cell) => cell.toLowerCase());
      return cells.some((cell) => cell.includes('national employment matrix title')) &&
        cells.some((cell) => cell.includes('occupation type')) &&
        cells.some((cell) => cell.includes('occupational openings'));
    });
    if (headerIndex < 0) continue;

    const occupations = new Map<string, MarketOccupation>();
    for (const row of rows.slice(headerIndex + 1)) {
      const cells = rowCells(row);
      if (cells.length < 12 || cells[2]?.toLowerCase() !== 'line item') continue;
      const title = cells[0]?.trim() ?? '';
      const soc = cells[1]?.trim() ?? '';
      const openingsThousands = numericValue(cells[10] ?? '');
      if (!title || !/^\d{2}-\d{4}$/.test(soc) || openingsThousands === null || openingsThousands <= 0) continue;
      occupations.set(soc, {
        title,
        soc,
        annualOpenings: Math.round(openingsThousands * 1000),
        medianAnnualWage: numericValue(cells[11] ?? ''),
        growthPercent: numericValue(cells[8] ?? '')
      });
    }
    const ranked = [...occupations.values()].sort((left, right) =>
      right.annualOpenings - left.annualOpenings || left.title.localeCompare(right.title)
    );
    if (ranked.length) return ranked;
  }
  throw new Error('BLS occupational projections did not contain the expected openings table.');
}

async function fetchNationalMarketDemand(): Promise<NationalMarketDemand> {
  await waitForSourceHttpHost('www.bls.gov');
  const response = await fetch(BLS_OCCUPATIONAL_PROJECTIONS_URL, {
    headers: {
      accept: 'text/html,application/xhtml+xml',
      'user-agent': 'Maxer/0.1 (national labor-market demand)'
    },
    signal: AbortSignal.timeout(10000),
    redirect: 'follow'
  });
  recordSourceHttpHostResponse('www.bls.gov', response.status, response.headers.get('retry-after'));
  if (!response.ok) throw new Error('BLS returned HTTP ' + response.status + '.');
  const html = await response.text();
  const occupations = parseBlsOccupationalOpenings(html);
  return {
    occupations,
    sourceUrl: BLS_OCCUPATIONAL_PROJECTIONS_URL,
    fetchedAt: new Date().toISOString(),
    stale: false,
    baseYear: 2025,
    endYear: 2035
  };
}

export async function getNationalMarketDemand(limit = 10): Promise<NationalMarketDemand> {
  const safeLimit = Math.max(1, Math.min(25, Math.floor(limit)));
  if (cachedSnapshot && Date.now() - cachedAt < CACHE_TTL_MS) {
    return { ...cachedSnapshot, occupations: cachedSnapshot.occupations.slice(0, safeLimit) };
  }

  if (!inFlight) inFlight = fetchNationalMarketDemand();
  try {
    const snapshot = await inFlight;
    cachedSnapshot = snapshot;
    cachedAt = Date.now();
    return { ...snapshot, occupations: snapshot.occupations.slice(0, safeLimit) };
  } catch (error) {
    if (cachedSnapshot) {
      return { ...cachedSnapshot, stale: true, occupations: cachedSnapshot.occupations.slice(0, safeLimit) };
    }
    throw error;
  } finally {
    inFlight = null;
  }
}
