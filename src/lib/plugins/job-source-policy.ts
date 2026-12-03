const RESTRICTED_PLUGIN_JOB_SOURCES = ['himalayas', 'remotive'] as const;

/**
 * These providers grant display access with restrictions that prohibit passing
 * their listings into third-party extensions or re-publishing pipelines.
 */
export function isPluginReadableJobSource(sourceNames: unknown): boolean {
  if (typeof sourceNames !== 'string') return true;
  const normalized = sourceNames.toLowerCase();
  return !RESTRICTED_PLUGIN_JOB_SOURCES.some((source) => normalized.includes(source));
}
