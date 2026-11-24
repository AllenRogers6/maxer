import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { rerankTopJobsLocally } from '#lib/server/local-ai-reranker.js';

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid rerank request.' }, { status: 400 });
    const jobIds=(body as {jobIds?:unknown}).jobIds;
    if(!Array.isArray(jobIds)||!jobIds.length||jobIds.length>50||jobIds.some((id)=>typeof id!=='string'||!id||id.length>80)) {
      return json({ error: 'Select between 1 and 50 job IDs.' }, { status: 400 });
    }
    return json({ result: await rerankTopJobsLocally(jobIds as string[]) });
  } catch (error) {
    const message=error instanceof Error?error.message:'The local reranker could not run.';
    return json({ error: message }, { status: message.includes('disabled')?409:503 });
  }
};
