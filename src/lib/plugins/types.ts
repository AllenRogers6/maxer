export const PLUGIN_PERMISSION_IDS = [
  'ui.pages',
  'ui.navigation',
  'ui.notifications',
  'jobs.read',
  'jobs.modify',
  'jobs.decorate',
  'applications.read',
  'planner.read',
  'networking.read',
  'storage'
] as const;

export type PluginPermission = (typeof PLUGIN_PERMISSION_IDS)[number];

export interface RuntimePlugin {
  id: string;
  name: string;
  version: string;
  description: string;
  sourceCode: string;
  permissions: PluginPermission[];
  assets?: Record<string, string>;
}

export interface PluginPageContribution {
  pluginId: string;
  pluginName: string;
  id: string;
  title: string;
  description: string;
}

export interface PluginJobDecoration {
  badges: string[];
  scoreAdjustment: number;
}
