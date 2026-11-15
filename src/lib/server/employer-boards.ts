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
  provider?: 'all' | 'greenhouse' | 'lever' | 'ashby' | 'breezy' | 'recruitee' | 'teamtailor' | 'workday' | 'oracle_hcm' | 'career_page';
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

const directoryById = new Map(EMPLOYER_BOARD_DIRECTORY.map((entry) => [entry.id, entry]));

export function searchEmployerBoardDirectory(options: EmployerBoardSearchOptions = {}): EmployerBoardSearchResult {
  const query = options.query?.trim().toLocaleLowerCase() ?? '';
  const provider = options.provider ?? 'all';
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const pageSize = Math.max(1, Math.min(50, Math.floor(options.pageSize ?? 30)));
  const client = getDatabase().sqlite;
  const rows = client.prepare(
    "SELECT s.id, s.kind, s.identifier, s.enabled FROM source_configurations s WHERE s.kind IN ('greenhouse','lever','ashby','breezy','recruitee','teamtailor','workday','oracle_hcm')"
  ).all() as Array<{ id: string; kind: string; identifier: string; enabled: number }>;
  const configured = new Map(rows.map((row) => [
    `${row.kind}:${row.identifier.toLocaleLowerCase()}`,
    row
  ]));
  const matching = EMPLOYER_BOARD_DIRECTORY.filter((entry) => {
    if (provider !== 'all' && entry.kind !== provider) return false;
    if (!query) return true;
    return `${entry.name} ${entry.identifier} ${entry.kind}`.toLocaleLowerCase().includes(query);
  });
  const total = matching.length;
  const boards = matching.slice((page - 1) * pageSize, page * pageSize).map((entry) => {
    const source = configured.get(`${entry.kind}:${entry.identifier.toLocaleLowerCase()}`);
    return {
      ...entry,
      configured: Boolean(source),
      enabled: source?.enabled === 1,
      sourceId: source?.id ?? null,
      permissionStatus: null
    };
  });
  return { boards, total, page, pageSize, pageCount: Math.ceil(total / pageSize) };
}

export function listEmployerBoardDirectory(): EmployerBoardState[] {
  const rows = getDatabase().sqlite.prepare(
    "SELECT s.id, s.kind, s.identifier, s.enabled FROM source_configurations s WHERE s.kind IN ('greenhouse','lever','ashby','breezy','recruitee','teamtailor','workday','oracle_hcm')"
  ).all() as Array<{ id: string; kind: string; identifier: string; enabled: number }>;
  const configured = new Map(rows.map((row) => [
    `${row.kind}:${row.identifier.toLocaleLowerCase()}`,
    row
  ]));
  return EMPLOYER_BOARD_DIRECTORY.map((entry) => {
    const source = configured.get(`${entry.kind}:${entry.identifier.toLocaleLowerCase()}`);
    return {
      ...entry,
      configured: Boolean(source),
      enabled: source?.enabled === 1,
      sourceId: source?.id ?? null,
      permissionStatus: null
    };
  });
}

export function setEmployerBoardEnabled(id: string, enabled: boolean): EmployerBoardState {
  const entry = directoryById.get(id);
  if (!entry) throw new Error('Choose an employer from the built-in directory.');
  if (entry.kind === 'career_page') throw new Error('This employer has an official careers link but no verified import API yet.');
  const source = getDatabase().sqlite.prepare(
    'SELECT id FROM source_configurations WHERE kind = ? AND lower(identifier) = lower(?)'
  ).get(entry.kind, entry.identifier) as { id: string } | undefined;
  if (source) {
    if (!updateSourceEnabled(source.id, enabled)) throw new Error('Employer board could not be updated.');
  } else if (enabled) {
    addSource({ kind: entry.kind, displayName: entry.name, identifier: entry.identifier });
  }
  const updatedSource = getDatabase().sqlite.prepare(
    'SELECT id, enabled FROM source_configurations WHERE kind = ? AND lower(identifier) = lower(?)'
  ).get(entry.kind, entry.identifier) as { id: string; enabled: number } | undefined;
  return {
    ...entry,
    configured: Boolean(updatedSource),
    enabled: updatedSource?.enabled === 1,
    sourceId: updatedSource?.id ?? null,
    permissionStatus: null
  };
}
