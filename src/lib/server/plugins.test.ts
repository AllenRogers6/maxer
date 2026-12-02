import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  createUserPlugin,
  deleteUserPlugin,
  getUserPluginStorage,
  getUserPluginManifest,
  listEnabledCodePlugins,
  listUserPlugins,
  pluginRulesTemplate,
  removeUserPluginStorage,
  setUserPluginStorage,
  updateUserPlugin
} from './plugins.js';
import { exportWorkspaceData } from './data-management.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function requirePlugin(id: string) {
  const plugin = listUserPlugins().find((item) => item.id === id);
  if (!plugin) throw new Error(`Expected plugin ${id} to exist.`);
  return plugin;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-plugins-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  getDatabase().sqlite.prepare('DELETE FROM user_plugins').run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('plugin capability re-consent UI', () => {
  it('shows an explicit capability diff and saves only after approval', () => {
    const page = readFileSync(new URL('../../routes/plugins/+page.svelte', import.meta.url), 'utf8');
    expect(page).toContain('Review plugin capability changes');
    expect(page).toContain('Capabilities being added');
    expect(page).toContain('Capabilities being removed');
    expect(page).toContain('Approve changes and save disabled');
    expect(page).toContain('pendingCapabilityDiff={added,removed}');
    const saveStart = page.indexOf('async function save(');
    const saveEnd = page.indexOf('async function persistPlugin(', saveStart);
    expect(page.slice(saveStart, saveEnd)).not.toContain('window.confirm(');
  });
});

describe('user-authored plugins', () => {
  it('stores code and permissions disabled until the owner enables it', () => {
    const sourceCode = "Maxer.registerPage({ id: 'home', title: 'Home', render() {} });";
    const { id } = createUserPlugin({
      name: 'Workspace helper',
      version: '1.0.0',
      description: 'Adds a private workspace page.',
      rules: pluginRulesTemplate(),
      sourceCode,
      permissions: ['ui.pages', 'storage']
    });

    expect(listUserPlugins()).toHaveLength(1);
    expect(listUserPlugins()[0]).toMatchObject({
      id,
      enabled: false,
      sourceCode,
      permissions: ['ui.pages', 'storage']
    });
    expect(listEnabledCodePlugins()).toHaveLength(0);
  });

  it('preserves code and granted permissions when enabled and exported', () => {
    const sourceCode = "Maxer.on('jobs.decorate', job => ({ badges: [job.title] }));";
    const { id } = createUserPlugin({
      name: 'Job labels',
      version: '1.2.0',
      description: '',
      rules: pluginRulesTemplate(),
      sourceCode,
      permissions: ['jobs.read', 'jobs.decorate']
    });
    const plugin = requirePlugin(id);
    expect(updateUserPlugin(id, {
      name: plugin.name,
      version: plugin.version,
      description: plugin.description,
      rules: plugin.rules,
      enabled: true
    })).toBe(true);

    expect(listEnabledCodePlugins()).toHaveLength(1);
    expect(listEnabledCodePlugins()[0]).toMatchObject({ id, sourceCode, permissions: ['jobs.read', 'jobs.decorate'] });
    expect(getUserPluginManifest(id)).toMatchObject({
      manifestVersion: 1,
      name: 'Job labels',
      sourceCode,
      permissions: ['jobs.read', 'jobs.decorate']
    });
    expect(exportWorkspaceData().data.user_plugins).toHaveLength(1);
    expect(exportWorkspaceData().data.user_plugins?.[0]).toMatchObject({
      id,
      source_code: sourceCode,
      permissions_json: JSON.stringify(['jobs.read', 'jobs.decorate'])
    });
  });

  it('disables an enabled plugin when its capabilities change', () => {
    const { id } = createUserPlugin({
      name: 'Capability update',
      version: '1.0.0',
      description: '',
      rules: pluginRulesTemplate(),
      sourceCode: 'void 0;',
      permissions: ['jobs.read']
    });
    const created = requirePlugin(id);
    updateUserPlugin(id, {
      name: created.name, version: created.version, description: created.description,
      rules: created.rules, enabled: true
    });
    const enabled = requirePlugin(id);
    expect(enabled.enabled).toBe(true);

    updateUserPlugin(id, {
      name: enabled.name, version: enabled.version, description: enabled.description,
      rules: enabled.rules, permissions: ['jobs.read', 'applications.read'], enabled: true
    });
    expect(listUserPlugins()[0]).toMatchObject({
      id, enabled: false, permissions: ['jobs.read', 'applications.read']
    });
    expect(listEnabledCodePlugins()).toHaveLength(0);
  });

  it('persists permission-scoped plugin settings in workspace storage', () => {
    const { id } = createUserPlugin({
      name: 'Settings plugin',
      version: '1.0.0',
      description: '',
      rules: pluginRulesTemplate(),
      sourceCode: 'void 0;',
      permissions: ['storage']
    });
    expect(() => getUserPluginStorage(id, 'theme')).toThrow('Enable the plugin');
    const plugin = requirePlugin(id);
    updateUserPlugin(id, {
      name: plugin.name, version: plugin.version, description: plugin.description,
      rules: plugin.rules, enabled: true
    });
    setUserPluginStorage(id, 'settings', { theme: 'dark', count: 2 });
    expect(getUserPluginStorage(id, 'settings')).toEqual({ theme: 'dark', count: 2 });
    expect(exportWorkspaceData().data.user_plugin_storage).toHaveLength(1);
    expect(removeUserPluginStorage(id, 'settings')).toBe(true);
    expect(getUserPluginStorage(id, 'settings')).toBeNull();
  });

  it('enforces the per-value and per-plugin storage limits', () => {
    const { id } = createUserPlugin({
      name: 'Storage limit plugin',
      version: '1.0.0',
      description: '',
      rules: pluginRulesTemplate(),
      sourceCode: 'void 0;',
      permissions: ['storage']
    });
    const plugin = requirePlugin(id);
    updateUserPlugin(id, {
      name: plugin.name, version: plugin.version, description: plugin.description,
      rules: plugin.rules, enabled: true
    });
    expect(() => setUserPluginStorage(id, 'large', 'x'.repeat(16385))).toThrow('16 KB');
    for (let index = 0; index < 4; index += 1) {
      setUserPluginStorage(id, 'item-' + index, 'x'.repeat(16000));
    }
    expect(() => setUserPluginStorage(id, 'overflow', 'x'.repeat(2000))).toThrow('64 KB');
  });

  it('requires explicit capabilities before accepting executable plugin code', () => {
    expect(() => createUserPlugin({
      name: 'Unpermissioned',
      version: '1.0.0',
      description: '',
      rules: pluginRulesTemplate(),
      sourceCode: 'void 0;',
      permissions: []
    })).toThrow('Select at least one permission');
  });

  it('rejects plugin code above the 32 KB limit', () => {
    expect(() => createUserPlugin({
      name: 'Oversized',
      version: '1.0.0',
      description: '',
      rules: pluginRulesTemplate(),
      sourceCode: 'x'.repeat(32769)
    })).toThrow('Plugin code must be 32 KB or smaller.');
  });

  it('removes a plugin from the enabled runtime when deleted', () => {
    const { id } = createUserPlugin({
      name: 'Temporary',
      version: '1.0.0',
      description: '',
      rules: pluginRulesTemplate(),
      sourceCode: 'void 0;',
      permissions: ['ui.pages', 'storage']
    });
    const plugin = requirePlugin(id);
    updateUserPlugin(id, { name: plugin.name, version: plugin.version, description: plugin.description, rules: plugin.rules, enabled: true });
    setUserPluginStorage(id, 'temporary', { value: true });
    expect(deleteUserPlugin(id)).toBe(true);
    expect(getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM user_plugin_storage WHERE plugin_id=?').get(id)).toMatchObject({ count: 0 });
    expect(getUserPluginManifest(id)).toBeNull();
    expect(listEnabledCodePlugins()).toHaveLength(0);
  });
});
