import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  getSearchPreferences,
  updateSearchPreferences,
  type StoredPreferences
} from './jobs.js';
import { getDatabase } from './db/index.js';

const PROFILE_LIMIT = 30;

const scoringSignalSchema = z.object({
  id: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(60),
  type: z.enum(['builtin', 'custom']),
  enabled: z.boolean(),
  weight: z.number().int().min(0).max(100),
  terms: z.array(z.string().trim().min(2).max(60)).max(20).optional()
}).strict().superRefine((signal, context) => {
  if (signal.type === 'custom' && !/^custom-[a-z0-9-]{8,56}$/i.test(signal.id)) {
    context.addIssue({ code: 'custom', message: 'Custom match signal identifiers are invalid.' });
  }
  if (signal.type === 'custom' && !signal.terms?.length) {
    context.addIssue({ code: 'custom', message: 'Custom match signals require at least one term.' });
  }
});

export const workspaceProfilePreferencesSchema = z.object({
  locationLabel: z.string().trim().min(2).max(120),
  postalCode: z.string().regex(/^\d{5}$/).nullable(),
  radiusMiles: z.number().int().min(1).max(150),
  employmentTypes: z.array(z.enum(['fulltime', 'parttime', 'internship', 'contract', 'temporary'])).min(1).max(5),
  includeRemote: z.boolean(),
  remoteRegionPreference: z.enum(['any', 'us-only']),
  preferredWorkArrangement: z.enum(['any', 'remote', 'hybrid', 'onsite']),
  includeContract: z.boolean(),
  includeGovernmentJobs: z.boolean(),
  minimumPayCents: z.number().int().min(0).max(20_000_000).nullable(),
  searchQuery: z.string().max(120),
  targetTitles: z.array(z.string().trim().min(1).max(80)).max(10),
  requiredKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  preferredKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  excludedKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  maxPostingAgeDays: z.number().int().min(1).max(365).nullable(),
  softRequiredKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  softExcludedKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  allowedCompanies: z.array(z.string().trim().min(1).max(100)).max(30),
  preferredCompanies: z.array(z.string().trim().min(1).max(100)).max(30),
  blockedCompanies: z.array(z.string().trim().min(1).max(100)).max(30),
  preferredIndustries: z.array(z.enum(['healthcare','technology','finance','education','retail','logistics','manufacturing','hospitality','construction','government','professional_services','cleaning_facilities'])).max(12),
  preferredShifts: z.array(z.enum(['day','evening','overnight','weekend','flexible'])).max(5),
  matchScoringSignals: z.array(scoringSignalSchema).max(28)
    .refine((signals) => signals.some((signal) => signal.enabled && signal.weight > 0),
      'Enable at least one match signal with a positive weight.')
    .refine((signals) => new Set(signals.map((signal) => signal.id)).size === signals.length,
      'Match signal identifiers must be unique.')
    .refine((signals) => new Set(signals.map((signal) => signal.label.toLocaleLowerCase())).size === signals.length,
      'Match signal names must be unique.'),
  maxCommuteMinutes: z.number().int().min(5).max(180),
  minimumPayHard: z.boolean(),
  maxPostingAgeHard: z.boolean(),
  maxCommuteHard: z.boolean(),
  workArrangementHard: z.boolean(),
  preferredIndustriesHard: z.boolean(),
  preferredShiftsHard: z.boolean(),
  recommendationFocus: z.enum(['balanced', 'pay', 'commute', 'relevance']),
  includeStretchRoles: z.boolean(),
  recommendationExplorationPercent: z.number().int().min(0).max(30),
  recommendationRelevanceWeight: z.number().int().min(0).max(100),
  recommendationQualificationWeight: z.number().int().min(0).max(100),
  recommendationPayWeight: z.number().int().min(0).max(100),
  recommendationCommuteWeight: z.number().int().min(0).max(100),
  recommendationFreshnessWeight: z.number().int().min(0).max(100),
  recommendationCompanyWeight: z.number().int().min(0).max(100),
  recommendationQualityWeight: z.number().int().min(0).max(100),
  recommendationBehaviorDecayDays: z.number().int().min(30).max(730),
  recommendationFeedbackDecayDays: z.number().int().min(7).max(730),
  recommendationMaxPerCompany: z.number().int().min(1).max(5),
  recommendationMaxPerSource: z.number().int().min(1).max(10),
  recommendationExplorationStrategy: z.enum(['balanced', 'adjacent-careers', 'new-employers', 'skill-expansion']),
  recommendationSemanticEnabled: z.boolean(),
  recommendationQualityTolerance: z.enum(['strict', 'balanced', 'inclusive'])
}).strict();

export type WorkspaceProfilePreferences = z.infer<typeof workspaceProfilePreferencesSchema>;

const PROFILE_PREFERENCE_KEYS = [
  'locationLabel', 'postalCode', 'radiusMiles', 'employmentTypes', 'includeRemote',
  'remoteRegionPreference', 'preferredWorkArrangement', 'includeContract', 'includeGovernmentJobs',
  'minimumPayCents', 'searchQuery', 'targetTitles', 'requiredKeywords', 'preferredKeywords',
  'excludedKeywords', 'maxPostingAgeDays', 'softRequiredKeywords', 'softExcludedKeywords',
  'allowedCompanies', 'preferredCompanies', 'blockedCompanies', 'preferredIndustries',
  'preferredShifts', 'matchScoringSignals', 'maxCommuteMinutes', 'minimumPayHard',
  'maxPostingAgeHard', 'maxCommuteHard', 'workArrangementHard', 'preferredIndustriesHard',
  'preferredShiftsHard', 'recommendationFocus', 'includeStretchRoles',
  'recommendationExplorationPercent', 'recommendationRelevanceWeight',
  'recommendationQualificationWeight', 'recommendationPayWeight', 'recommendationCommuteWeight',
  'recommendationFreshnessWeight', 'recommendationCompanyWeight', 'recommendationQualityWeight',
  'recommendationBehaviorDecayDays', 'recommendationFeedbackDecayDays',
  'recommendationMaxPerCompany', 'recommendationMaxPerSource',
  'recommendationExplorationStrategy', 'recommendationSemanticEnabled',
  'recommendationQualityTolerance'
] as const satisfies readonly (keyof StoredPreferences)[];

export interface WorkspacePersonalizationProfile {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceProfileSyncItem extends WorkspacePersonalizationProfile {
  preferences: WorkspaceProfilePreferences;
}

export class WorkspacePersonalizationError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'WorkspacePersonalizationError';
  }
}

function validateName(value: unknown): string {
  if (typeof value !== 'string') throw new WorkspacePersonalizationError('Provide a profile name.');
  const name = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!name || name.length > 80) throw new WorkspacePersonalizationError('Profile names must be 1 to 80 characters.');
  return name;
}

function validateDescription(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new WorkspacePersonalizationError('Provide a valid profile description.');
  const description = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (description.length > 300) throw new WorkspacePersonalizationError('Profile descriptions cannot exceed 300 characters.');
  return description;
}

function snapshotPreferences(preferences: StoredPreferences): WorkspaceProfilePreferences {
  const selected = Object.fromEntries(PROFILE_PREFERENCE_KEYS.map((key) => [key, preferences[key]]));
  const parsed = workspaceProfilePreferencesSchema.safeParse(selected);
  if (!parsed.success) throw new WorkspacePersonalizationError('The current search preferences cannot be saved as a profile.');
  return parsed.data;
}

function parseStoredPreferences(value: string): WorkspaceProfilePreferences {
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch {
    throw new WorkspacePersonalizationError('This personalization profile contains invalid saved settings.', 409);
  }
  const result = workspaceProfilePreferencesSchema.safeParse(parsed);
  if (!result.success) {
    throw new WorkspacePersonalizationError('This personalization profile contains unsupported or invalid settings.', 409);
  }
  return result.data;
}

function mapProfile(row: {
  id: string; name: string; description: string; createdAt: string; updatedAt: string;
}): WorkspacePersonalizationProfile {
  return row;
}

export function listWorkspacePersonalizationProfiles(): WorkspacePersonalizationProfile[] {
  return getDatabase().sqlite.prepare(
    'SELECT id, name, description, created_at AS createdAt, updated_at AS updatedAt ' +
    'FROM workspace_personalization_profiles ORDER BY name COLLATE NOCASE, id LIMIT ?'
  ).all(PROFILE_LIMIT) as WorkspacePersonalizationProfile[];
}

export function createWorkspacePersonalizationProfile(input: {
  name: unknown; description?: unknown;
}): WorkspacePersonalizationProfile {
  const client = getDatabase().sqlite;
  const count = Number((client.prepare('SELECT COUNT(*) AS count FROM workspace_personalization_profiles').get() as { count: number }).count);
  if (count >= PROFILE_LIMIT) throw new WorkspacePersonalizationError('A workspace can contain up to 30 personalization profiles.', 409);
  const id = randomUUID();
  const name = validateName(input.name);
  const description = validateDescription(input.description);
  const preferences = snapshotPreferences(getSearchPreferences());
  const now = new Date().toISOString();
  try {
    client.prepare(
      'INSERT INTO workspace_personalization_profiles (id, name, description, preferences_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, name, description, JSON.stringify(preferences), now, now);
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw new WorkspacePersonalizationError('A personalization profile with that name already exists.', 409);
    }
    throw error;
  }
  return { id, name, description, createdAt: now, updatedAt: now };
}

export function updateWorkspacePersonalizationProfile(
  id: string,
  input: { name: unknown; description?: unknown }
): WorkspacePersonalizationProfile | null {
  const client = getDatabase().sqlite;
  const name = validateName(input.name);
  const description = validateDescription(input.description);
  const preferences = snapshotPreferences(getSearchPreferences());
  const now = new Date().toISOString();
  try {
    const result = client.prepare(
      'UPDATE workspace_personalization_profiles SET name = ?, description = ?, preferences_json = ?, updated_at = ? WHERE id = ?'
    ).run(name, description, JSON.stringify(preferences), now, id);
    if (!result.changes) return null;
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw new WorkspacePersonalizationError('A personalization profile with that name already exists.', 409);
    }
    throw error;
  }
  const row = client.prepare(
    'SELECT id, name, description, created_at AS createdAt, updated_at AS updatedAt FROM workspace_personalization_profiles WHERE id = ?'
  ).get(id) as WorkspacePersonalizationProfile | undefined;
  return row ? mapProfile(row) : null;
}

export function applyWorkspacePersonalizationProfile(id: string): WorkspacePersonalizationProfile {
  const client = getDatabase().sqlite;
  const row = client.prepare(
    'SELECT id, name, description, preferences_json AS preferencesJson, created_at AS createdAt, updated_at AS updatedAt FROM workspace_personalization_profiles WHERE id = ?'
  ).get(id) as (WorkspacePersonalizationProfile & { preferencesJson: string }) | undefined;
  if (!row) throw new WorkspacePersonalizationError('Personalization profile was not found.', 404);
  const preferences = parseStoredPreferences(row.preferencesJson);
  updateSearchPreferences({ ...getSearchPreferences(), ...preferences });
  return mapProfile(row);
}

export function deleteWorkspacePersonalizationProfile(id: string): boolean {
  return getDatabase().sqlite.prepare(
    'DELETE FROM workspace_personalization_profiles WHERE id = ?'
  ).run(id).changes > 0;
}

export function listWorkspaceProfileSyncItems(): WorkspaceProfileSyncItem[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT id, name, description, preferences_json AS preferencesJson, created_at AS createdAt, updated_at AS updatedAt ' +
    'FROM workspace_personalization_profiles ORDER BY name COLLATE NOCASE, id LIMIT ?'
  ).all(PROFILE_LIMIT) as Array<WorkspacePersonalizationProfile & { preferencesJson: string }>;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    preferences: parseStoredPreferences(row.preferencesJson)
  }));
}

export function importWorkspaceProfileSyncItems(
  bundleId: string,
  fingerprint: string,
  items: WorkspaceProfileSyncItem[]
): { imported: number; alreadyImported: boolean } {
  if (!/^[0-9a-f-]{36}$/i.test(bundleId) || !/^[a-f0-9]{64}$/.test(fingerprint)) {
    throw new WorkspacePersonalizationError('The sync bundle identity is invalid.');
  }
  const client = getDatabase().sqlite;
  const receipt = client.prepare(
    'SELECT fingerprint FROM workspace_sync_imports WHERE bundle_id = ?'
  ).get(bundleId) as { fingerprint: string } | undefined;
  if (receipt) {
    if (receipt.fingerprint !== fingerprint) {
      throw new WorkspacePersonalizationError('This sync bundle ID was already used with different contents.', 409);
    }
    return { imported: 0, alreadyImported: true };
  }

  if (items.length > PROFILE_LIMIT) throw new WorkspacePersonalizationError('A sync bundle may contain up to 30 profiles.');
  const validated = items.map((item) => {
    const name = validateName(item.name);
    const description = validateDescription(item.description);
    const preferences = workspaceProfilePreferencesSchema.safeParse(item.preferences);
    if (!preferences.success) throw new WorkspacePersonalizationError('A sync bundle contains invalid profile settings.');
    return { id: item.id, name, description, preferences: preferences.data, createdAt: item.createdAt };
  });
  if (new Set(validated.map((item) => item.name.toLocaleLowerCase())).size !== validated.length) {
    throw new WorkspacePersonalizationError('A sync bundle contains duplicate profile names.');
  }

  const importedAt = new Date().toISOString();
  const save = client.transaction(() => {
    const names = new Set((client.prepare(
      'SELECT name FROM workspace_personalization_profiles'
    ).all() as Array<{ name: string }>).map((item) => item.name.toLocaleLowerCase()));
    const existingIds = new Set((client.prepare(
      'SELECT id FROM workspace_personalization_profiles'
    ).all() as Array<{ id: string }>).map((item) => item.id));
    let imported = 0;
    for (const item of validated) {
      const desiredName = item.name;
      let name = desiredName;
      if (names.has(name.toLocaleLowerCase())) {
        name = desiredName.slice(0, 70) + ' (Imported)';
        let suffix = 2;
        while (names.has(name.toLocaleLowerCase())) {
          const suffixText = ' (Imported ' + suffix + ')';
          name = desiredName.slice(0, 80 - suffixText.length) + suffixText;
          suffix += 1;
        }
      }
      if (names.size >= PROFILE_LIMIT && imported > 0) {
        throw new WorkspacePersonalizationError('There is not enough space for all profiles in this sync bundle.', 409);
      }
      if (names.size >= PROFILE_LIMIT) {
        throw new WorkspacePersonalizationError('This workspace already has the maximum of 30 personalization profiles.', 409);
      }
      const id = existingIds.has(item.id) ? randomUUID() : item.id;
      const createdAt = Number.isFinite(Date.parse(item.createdAt)) ? new Date(item.createdAt).toISOString() : importedAt;
      client.prepare(
        'INSERT INTO workspace_personalization_profiles (id, name, description, preferences_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, name, item.description, JSON.stringify(item.preferences), createdAt, importedAt);
      existingIds.add(id);
      names.add(name.toLocaleLowerCase());
      imported += 1;
    }
    client.prepare(
      'INSERT INTO workspace_sync_imports (bundle_id, fingerprint, imported_at, imported_count) VALUES (?, ?, ?, ?)'
    ).run(bundleId, fingerprint, importedAt, imported);
    return imported;
  });
  return { imported: save.immediate(), alreadyImported: false };
}
