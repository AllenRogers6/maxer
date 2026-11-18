import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  createUserPlugin,
  deleteUserPlugin,
  getUserPluginManifest,
  listEnabledCodePlugins,
  listUserPlugins,
  pluginRulesTemplate,
  updateUserPlugin
} from './plugins.js';
import { exportWorkspaceData } from './data-management.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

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
    const plugin = listUserPlugins()[0]!;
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
    expect(exportWorkspaceData().data.user_plugins[0]).toMatchObject({
      id,
      source_code: sourceCode,
      permissions_json: JSON.stringify(['jobs.read', 'jobs.decorate'])
    });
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
      permissions: ['ui.pages']
    });
    expect(deleteUserPlugin(id)).toBe(true);
    expect(getUserPluginManifest(id)).toBeNull();
    expect(listEnabledCodePlugins()).toHaveLength(0);
  });
});
