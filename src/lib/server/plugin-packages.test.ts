import { describe, expect, it } from 'vitest';
import { createPluginPackage, inspectPluginPackage, type PluginPackageManifest } from './plugin-packages.js';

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
    expect(() => inspectPluginPackage(archive)).toThrow();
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
});
