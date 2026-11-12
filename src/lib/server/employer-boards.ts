import { EMPLOYER_BOARD_DIRECTORY, type EmployerBoardDirectoryEntry } from '../employer-board-directory.js';
import { getDatabase } from './db/index.js';
import { addSource, updateSourceEnabled } from './jobs.js';

export interface EmployerBoardState extends EmployerBoardDirectoryEntry {
  configured: boolean;
  enabled: boolean;
  sourceId: string | null;
  permissionStatus: string | null;
}

export function listEmployerBoardDirectory(): EmployerBoardState[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT s.id, s.kind, s.identifier, s.enabled, p.status AS permissionStatus FROM source_configurations s LEFT JOIN source_access_policies p ON p.source_configuration_id = s.id WHERE s.kind IN (\'greenhouse\',\'lever\')'
  ).all() as Array<{ id: string; kind: string; identifier: string; enabled: number; permissionStatus: string | null }>;
  return EMPLOYER_BOARD_DIRECTORY.map((entry) => {
    const source = rows.find((row) => row.kind === entry.kind && row.identifier.toLowerCase() === entry.identifier.toLowerCase());
    return {
      ...entry,
      configured: Boolean(source),
      enabled: source?.enabled === 1,
      sourceId: source?.id ?? null,
      permissionStatus: source?.permissionStatus ?? null
    };
  });
}

export function setEmployerBoardEnabled(id: string, enabled: boolean): EmployerBoardState {
  const entry = EMPLOYER_BOARD_DIRECTORY.find((item) => item.id === id);
  if (!entry) throw new Error('Choose an employer from the built-in directory.');
  const state = listEmployerBoardDirectory().find((item) => item.id === id);
  if (state?.sourceId) {
    updateSourceEnabled(state.sourceId, enabled);
  } else if (enabled) {
    addSource({ kind: entry.kind, displayName: entry.name, identifier: entry.identifier });
  }
  const updated = listEmployerBoardDirectory().find((item) => item.id === id);
  if (!updated) throw new Error('Employer board could not be loaded.');
  return updated;
}
