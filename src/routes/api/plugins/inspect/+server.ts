import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { createPluginPackageInspectionTicket, inspectPluginPackage } from '#lib/server/plugin-packages.js';

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let form: FormData;
  try { form = await request.formData(); }
  catch { return json({ error: 'Select a valid .maxer-plugin package.' }, { status: 400 }); }

  const candidate = form.get('package');
  if (!candidate || typeof candidate === 'string' || typeof candidate.arrayBuffer !== 'function') {
    return json({ error: 'Select a .maxer-plugin package.' }, { status: 400 });
  }
  if (!candidate.name.toLowerCase().endsWith('.maxer-plugin')) {
    return json({ error: 'Plugin packages must use the .maxer-plugin extension.' }, { status: 415 });
  }
  if (candidate.size < 22 || candidate.size > MAX_UPLOAD_BYTES) {
    return json({ error: 'Plugin packages must be 4 MB or smaller.' }, { status: 413 });
  }

  try {
    const inspected = inspectPluginPackage(Buffer.from(await candidate.arrayBuffer()));
    return json({
      manifest: inspected.manifest,
      sourceCode: inspected.sourceCode,
      assetNames: inspected.assetNames,
      sha256: inspected.sha256,
      compatibility: inspected.compatibility,
      packageBytes: candidate.size,
      inspectionToken: createPluginPackageInspectionTicket(locals.ownerId, inspected.sha256)
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The plugin package could not be inspected.' }, { status: 400 });
  }
};
