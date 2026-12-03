import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPluginPackage, createPluginPackageInspectionTicket, consumePluginPackageInspectionTicket, inspectPluginPackage, loadPluginRuntimeAssets, readInstalledPluginPackage, removeInstalledPluginPackage, removeAllInstalledPluginPackages, saveInstalledPluginPackage, syncInstalledPluginPackage, type PluginPackageManifest } from './plugin-packages.js';

const rules = {
  matchTerms: ['entry level'],
  excludeTerms: [],
  scoreAdjustment: 2,
  badge: 'Entry-level',
  categorySlugs: []
};

function manifest(overrides: Partial<PluginPackageManifest> = {}): PluginPackageManifest {
  return {
    manifestVersion: 1,
    id: 'entry-level-helper',
    name: 'Entry-level Helper',
    version: '1.0.0',
    author: 'Maxer example',
    description: 'Adds an entry-level label.',
    entryPoint: 'plugin.js',
    compatibility: { maxerApiVersion: 1 },
    permissions: ['jobs.read', 'jobs.decorate', 'ui.pages'],
    rules,
    ...overrides
  };
}

describe('downloadable Maxer plugin packages', () => {
  it('round-trips a manifest, JavaScript entry point, and static assets', () => {
    const sourceCode = "Maxer.on('jobs.decorate', job => ({ badges: job.title.includes('Junior') ? ['Junior role'] : [] }));";
    const logo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const archive = createPluginPackage({
      manifest: manifest(),
      sourceCode,
      assets: new Map([['assets/logo.svg', logo], ['assets/plugin.css', Buffer.from('.card{padding:8px}')]])
    });
    const inspected = inspectPluginPackage(archive);

    expect(inspected.manifest.name).toBe('Entry-level Helper');
    expect(inspected.manifest.author).toBe('Maxer example');
    expect(inspected.manifest.permissions).toEqual(['jobs.read', 'jobs.decorate', 'ui.pages']);
    expect(inspected.sourceCode).toBe(sourceCode);
    expect(inspected.assets.get('assets/logo.svg')).toEqual(logo);
    expect(inspected.assetNames).toEqual(['assets/logo.svg', 'assets/plugin.css']);
    expect(inspected.compatibility.compatible).toBe(true);
    expect(inspected.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects packages that contain path traversal assets', () => {
    expect(() => createPluginPackage({
      manifest: manifest(),
      sourceCode: 'void 0;',
      assets: new Map([['assets/../outside.svg', Buffer.from('bad')]])
    })).toThrow('unsafe file path');
  });

  it('rejects path traversal encoded in a ZIP central directory', () => {
    const archive = createPluginPackage({ manifest: manifest(), sourceCode: 'void 0;' });
    const malicious = Buffer.from(archive);
    const original = Buffer.from('plugin.js');
    const replacement = Buffer.from('../bad.tx');
    let offset = malicious.indexOf(original);
    let replacements = 0;
    while (offset >= 0) {
      replacement.copy(malicious, offset);
      replacements += 1;
      offset = malicious.indexOf(original, offset + original.length);
    }
    expect(replacements).toBe(2);
    expect(() => inspectPluginPackage(malicious)).toThrow('unsafe file path');
  });

  it('rejects corrupted archive entries before installation', () => {
    const archive = Buffer.from(createPluginPackage({ manifest: manifest(), sourceCode: 'void 0;' }));
    const nameLength = archive.readUInt16LE(26);
    const extraLength = archive.readUInt16LE(28);
    const dataOffset = 30 + nameLength + extraLength + 2;
    archive.writeUInt8(archive.readUInt8(dataOffset) ^ 0xff, dataOffset);
    expect(() => inspectPluginPackage(archive)).toThrow(Error);
  });

  it('reports a package that requires a newer Maxer version as incompatible', () => {
    const archive = createPluginPackage({
      manifest: manifest({ compatibility: { maxerApiVersion: 1, minVersion: '0.2.0' } }),
      sourceCode: 'void 0;'
    });
    expect(inspectPluginPackage(archive).compatibility).toMatchObject({
      compatible: false,
      message: 'This plugin requires Maxer 0.2.0 or newer.'
    });
  });

  it('rejects unsupported plugin API versions during inspection', () => {
    const archive = createPluginPackage({
      manifest: manifest({ compatibility: { maxerApiVersion: 2 } }),
      sourceCode: 'void 0;'
    });
    expect(inspectPluginPackage(archive).compatibility.compatible).toBe(false);
  });

  it('enforces the JavaScript entry-point size limit', () => {
    expect(() => createPluginPackage({
      manifest: manifest(),
      sourceCode: 'x'.repeat(32 * 1024 + 1)
    })).toThrow('32 KB or smaller');
  });

  it('persists package files in the application data directory and syncs later edits', () => {
    const originalDataDirectory = process.env.MAXER_DATA_DIR;
    const dataDirectory = mkdtempSync(join(tmpdir(), 'maxer-package-test-'));
    const pluginId = '123e4567-e89b-12d3-a456-426614174000';
    const sourceCode = "Maxer.on('jobs.decorate', () => ({ badges: ['Original'] }));";
    const logo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    process.env.MAXER_DATA_DIR = dataDirectory;
    try {
      const inspected = inspectPluginPackage(createPluginPackage({
        manifest: manifest(),
        sourceCode,
        assets: new Map([['assets/logo.svg', logo]])
      }));
      saveInstalledPluginPackage(pluginId, inspected);
      const packagePath = join(dataDirectory, 'plugins', pluginId);
      expect(readFileSync(join(packagePath, 'plugin.js'), 'utf8')).toBe(sourceCode);
      expect(readInstalledPluginPackage(pluginId).assets.get('assets/logo.svg')).toEqual(logo);
      expect(loadPluginRuntimeAssets(pluginId)['assets/logo.svg']).toMatch(/^data:image\/svg\+xml;base64,/);

      const updatedSource = "Maxer.on('jobs.decorate', () => ({ badges: ['Updated'] }));";
      syncInstalledPluginPackage(pluginId, {
        name: 'Renamed Helper',
        version: '1.1.0',
        description: 'Updated description',
        rules,
        sourceCode: updatedSource,
        permissions: ['jobs.read', 'jobs.decorate']
      });
      expect(readFileSync(join(packagePath, 'plugin.js'), 'utf8')).toBe(updatedSource);
      expect(readInstalledPluginPackage(pluginId).manifest).toMatchObject({
        name: 'Renamed Helper',
        version: '1.1.0',
        author: 'Maxer example',
        description: 'Updated description'
      });
      expect(readInstalledPluginPackage(pluginId).assets.get('assets/logo.svg')).toEqual(logo);

      removeInstalledPluginPackage(pluginId);
      expect(existsSync(packagePath)).toBe(false);
    } finally {
      if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
      else process.env.MAXER_DATA_DIR = originalDataDirectory;
      rmSync(dataDirectory, { recursive: true, force: true });
    }
  });

  it('removes all installed plugin package files during workspace cleanup', () => {
    const originalDataDirectory = process.env.MAXER_DATA_DIR;
    const dataDirectory = mkdtempSync(join(tmpdir(), 'maxer-package-cleanup-test-'));
    const firstId = '123e4567-e89b-12d3-a456-426614174001';
    const secondId = '123e4567-e89b-12d3-a456-426614174002';
    process.env.MAXER_DATA_DIR = dataDirectory;
    try {
      for (const pluginId of [firstId, secondId]) {
        saveInstalledPluginPackage(pluginId, inspectPluginPackage(createPluginPackage({
          manifest: manifest(),
          sourceCode: 'void 0;'
        })));
      }
      const packageRoot = join(dataDirectory, 'plugins');
      expect(existsSync(join(packageRoot, firstId))).toBe(true);
      expect(existsSync(join(packageRoot, secondId))).toBe(true);
      removeAllInstalledPluginPackages();
      expect(existsSync(packageRoot)).toBe(false);
      removeAllInstalledPluginPackages();
    } finally {
      if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
      else process.env.MAXER_DATA_DIR = originalDataDirectory;
      rmSync(dataDirectory, { recursive: true, force: true });
    }
  });

  it('requires an unexpired one-time inspection ticket for the same owner and package digest', () => {
    const token = createPluginPackageInspectionTicket('owner-1', 'a'.repeat(64));
    expect(consumePluginPackageInspectionTicket(token, 'owner-2', 'a'.repeat(64))).toBe(false);
    const validToken = createPluginPackageInspectionTicket('owner-1', 'b'.repeat(64));
    expect(consumePluginPackageInspectionTicket(validToken, 'owner-1', 'c'.repeat(64))).toBe(false);
    const nextToken = createPluginPackageInspectionTicket('owner-1', 'd'.repeat(64));
    expect(consumePluginPackageInspectionTicket(nextToken, 'owner-1', 'd'.repeat(64))).toBe(true);
    expect(consumePluginPackageInspectionTicket(nextToken, 'owner-1', 'd'.repeat(64))).toBe(false);
  });

});
