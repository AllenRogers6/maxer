import { normalizePublicHttpsUrl } from '../application-platforms.js';
import {
  EMPLOYER_BOARD_DIRECTORY,
  type EmployerBoardDirectoryEntry
} from '../employer-board-directory.js';
import { getDatabase } from './db/index.js';
import { addSource, updateSourceEnabled } from './jobs.js';

export interface EmployerBoardState extends EmployerBoardDirectoryEntry {
  configured: boolean;
  enabled: boolean;
  sourceId: string | null;
  permissionStatus: string | null;
}

export interface EmployerBoardSearchOptions {
  query?: string;
  provider?: 'all' | 'greenhouse' | 'lever' | 'ashby' | 'breezy' | 'recruitee' | 'teamtailor' | 'workday' | 'career_page';
  page?: number;
  pageSize?: number;
}

export interface EmployerBoardSearchResult {
  boards: EmployerBoardState[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

interface ConfiguredSource {
  id: string;
  kind: string;
  identifier: string;
  enabled: number;
  permissionStatus: string | null;
}

const directoryById = new Map(EMPLOYER_BOARD_DIRECTORY.map((entry) => [entry.id, entry]));

function normalizedPublicPageUrl(value: string): string {
  const normalized = normalizePublicHttpsUrl(value);
  return normalized ? normalized.replace(/\/$/, '') : value.trim().toLowerCase();
}

function listConfiguredSources(): ConfiguredSource[] {
  return getDatabase().sqlite.prepare(
    "SELECT s.id, s.kind, s.identifier, s.enabled, p.status AS permissionStatus FROM source_configurations s LEFT JOIN source_access_policies p ON p.source_configuration_id = s.id WHERE s.kind IN ('greenhouse','lever','ashby','breezy','recruitee','teamtailor','workday','public_page')"
  ).all() as ConfiguredSource[];
}

function sourceForEntry(entry: EmployerBoardDirectoryEntry, sources: ConfiguredSource[]): ConfiguredSource | undefined {
  if (entry.kind === 'career_page') {
    const url = normalizedPublicPageUrl(entry.careersUrl);
    return sources.find((source) =>
      source.kind === 'public_page' && normalizedPublicPageUrl(source.identifier) === url
    );
  }
  return sources.find((source) =>
    source.kind === entry.kind && source.identifier.toLocaleLowerCase() === entry.identifier.toLocaleLowerCase()
  );
}

function mapBoard(entry: EmployerBoardDirectoryEntry, sources: ConfiguredSource[]): EmployerBoardState {
  const source = sourceForEntry(entry, sources);
  return {
    ...entry,
    configured: Boolean(source),
    enabled: source?.enabled === 1,
    sourceId: source?.id ?? null,
    permissionStatus: source?.permissionStatus ?? null
  };
}

export function searchEmployerBoardDirectory(options: EmployerBoardSearchOptions = {}): EmployerBoardSearchResult {
  const query = options.query?.trim().toLocaleLowerCase() ?? '';
  const provider = options.provider ?? 'all';
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const pageSize = Math.max(1, Math.min(50, Math.floor(options.pageSize ?? 30)));
  const matching = EMPLOYER_BOARD_DIRECTORY.filter((entry) => {
    if (provider !== 'all' && entry.kind !== provider) return false;
    if (!query) return true;
    return `${entry.name} ${entry.identifier} ${entry.kind}`.toLocaleLowerCase().includes(query);
  });
  const sources = listConfiguredSources();
  const boards = matching.slice((page - 1) * pageSize, page * pageSize)
    .map((entry) => mapBoard(entry, sources));
  return { boards, total: matching.length, page, pageSize, pageCount: Math.ceil(matching.length / pageSize) };
}

export function listEmployerBoardDirectory(): EmployerBoardState[] {
  const sources = listConfiguredSources();
  return EMPLOYER_BOARD_DIRECTORY.map((entry) => mapBoard(entry, sources));
}

export function setEmployerBoardEnabled(id: string, enabled: boolean): EmployerBoardState {
  const entry = directoryById.get(id);
  if (!entry) throw new Error('Choose an employer from the built-in directory.');
  const sources = listConfiguredSources();
  const source = sourceForEntry(entry, sources);

  if (entry.kind === 'career_page') {
    if (enabled && !source) {
      addSource({ kind: 'public_page', displayName: entry.name, identifier: entry.careersUrl });
    } else if (source && source.enabled !== Number(enabled)) {
      updateSourceEnabled(source.id, enabled);
    }
    return mapBoard(entry, listConfiguredSources());
  }

  if (source) {
    if (source.enabled !== Number(enabled) && !updateSourceEnabled(source.id, enabled)) {
      throw new Error('Employer board could not be updated.');
    }
  } else if (enabled) {
    addSource({ kind: entry.kind, displayName: entry.name, identifier: entry.identifier });
  }

  const updated = mapBoard(entry, listConfiguredSources());
  return updated;
}
