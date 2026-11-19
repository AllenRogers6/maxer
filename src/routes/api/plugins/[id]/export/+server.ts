import { json } from '@sveltejs/kit';
import { getUserPluginManifest } from '#lib/server/plugins.js';
import { createPluginPackage, readInstalledPluginPackage, type PluginPackageManifest } from '#lib/server/plugin-packages.js';
import type { RequestHandler } from './$types.js';

function safeHttps(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try { return new URL(value).protocol === 'https:' ? value : undefined; }
  catch { return undefined; }
}

export const GET: RequestHandler = ({ locals, params, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const plugin = getUserPluginManifest(params.id);
  if (!plugin) return json({ error: 'Plugin was not found.' }, { status: 404 });

  if (url.searchParams.get('format') === 'json') {
    return new Response(JSON.stringify(plugin, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': 'attachment; filename="maxer-plugin.json"',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff'
      }
    });
  }

  try {
    const stored = readInstalledPluginPackage(params.id);
    const extras = stored.manifest ?? {};
    const author = typeof extras.author === 'string' ? extras.author.slice(0, 100) : undefined;
    const homepage = safeHttps(extras.homepage);
    const repository = safeHttps(extras.repository);
    const id = typeof extras.id === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/.test(extras.id) ? extras.id : undefined;
    const storedCompatibility = extras.compatibility && typeof extras.compatibility === 'object'
      ? extras.compatibility as Record<string, unknown> : {};
    const minVersion = typeof storedCompatibility.minVersion === 'string' && /^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$/.test(storedCompatibility.minVersion) ? storedCompatibility.minVersion : undefined;
    const maxVersion = typeof storedCompatibility.maxVersion === 'string' && /^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$/.test(storedCompatibility.maxVersion) ? storedCompatibility.maxVersion : undefined;
    const manifest: PluginPackageManifest = {
      manifestVersion: 1,
      ...(id ? { id } : {}),
      name: plugin.name,
      version: plugin.version,
      description: plugin.description,
      entryPoint: 'plugin.js',
      ...(author ? { author } : {}),
      ...(homepage ? { homepage } : {}),
      ...(repository ? { repository } : {}),
      compatibility: { maxerApiVersion: 1, ...(minVersion ? { minVersion } : {}), ...(maxVersion ? { maxVersion } : {}) },
      permissions: plugin.permissions,
      rules: plugin.rules
    };
    const archive = createPluginPackage({ manifest, sourceCode: plugin.sourceCode, assets: stored.assets });
    const filename = plugin.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'maxer-plugin';
    return new Response(new Uint8Array(archive), {
      headers: {
        'content-type': 'application/zip',
        'content-disposition': 'attachment; filename="' + filename + '.maxer-plugin"',
        'content-length': String(archive.length),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff'
      }
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The plugin package could not be exported.' }, { status: 500 });
  }
};
