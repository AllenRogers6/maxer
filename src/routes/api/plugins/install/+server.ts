import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { createUserPlugin, deleteUserPlugin } from '#lib/server/plugins.js';
import { consumePluginPackageInspectionTicket, inspectPluginPackage, saveInstalledPluginPackage } from '#lib/server/plugin-packages.js';
import { PLUGIN_PERMISSION_IDS } from '#lib/plugins/types.js';

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const grantsSchema = z.array(z.enum(PLUGIN_PERMISSION_IDS)).max(PLUGIN_PERMISSION_IDS.length);

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let form: FormData;
  try { form = await request.formData(); }
  catch { return json({ error: 'Select a valid .maxer-plugin package.' }, { status: 400 }); }

  const candidate = form.get('package');
  if (!candidate || typeof candidate === 'string' || typeof candidate.arrayBuffer !== 'function' ||
      !candidate.name.toLowerCase().endsWith('.maxer-plugin')) {
    return json({ error: 'Select a valid .maxer-plugin package.' }, { status: 400 });
  }
  if (candidate.size < 22 || candidate.size > MAX_UPLOAD_BYTES) {
    return json({ error: 'Plugin packages must be 4 MB or smaller.' }, { status: 413 });
  }

  let grants: unknown;
  try { grants = JSON.parse(String(form.get('permissions') ?? '[]')); }
  catch { return json({ error: 'Plugin permissions are invalid.' }, { status: 400 }); }
  const parsedGrants = grantsSchema.safeParse(grants);
  if (!parsedGrants.success) return json({ error: 'Plugin permissions are invalid.' }, { status: 400 });

  let inspected: ReturnType<typeof inspectPluginPackage>;
  try { inspected = inspectPluginPackage(Buffer.from(await candidate.arrayBuffer())); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'The plugin package could not be inspected.' }, { status: 400 }); }

  const inspectionToken = String(form.get('inspectionToken') ?? '');
  if (!inspectionToken || !consumePluginPackageInspectionTicket(inspectionToken, locals.ownerId, inspected.sha256)) {
    return json({ error: 'Inspect this exact package again before installing it.' }, { status: 409 });
  }

  if (!inspected.compatibility.compatible) {
    return json({ error: inspected.compatibility.message }, { status: 409 });
  }
  const requested = new Set(inspected.manifest.permissions);
  if (parsedGrants.data.some((permission) => !requested.has(permission))) {
    return json({ error: 'You can grant only permissions requested in the plugin manifest.' }, { status: 400 });
  }
  if (inspected.sourceCode.trim() && parsedGrants.data.length === 0) {
    return json({ error: 'Grant at least one capability to install an executable plugin.' }, { status: 400 });
  }
  if (!inspected.sourceCode.trim() && parsedGrants.data.length > 0) {
    return json({ error: 'A rule-only plugin cannot receive code runtime capabilities.' }, { status: 400 });
  }

  let pluginId = '';
  try {
    const created = createUserPlugin({
      name: inspected.manifest.name,
      version: inspected.manifest.version,
      description: inspected.manifest.description,
      rules: inspected.manifest.rules,
      sourceCode: inspected.sourceCode,
      permissions: parsedGrants.data
    });
    pluginId = created.id;
    saveInstalledPluginPackage(pluginId, inspected);
    return json({ ok: true, id: pluginId }, { status: 201 });
  } catch (error) {
    if (pluginId) deleteUserPlugin(pluginId);
    return json({ error: error instanceof Error ? error.message : 'The plugin could not be installed.' }, { status: 409 });
  }
};
