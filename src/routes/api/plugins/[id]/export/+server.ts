import { json } from '@sveltejs/kit';
import { getUserPluginManifest } from '#lib/server/plugins.js';
import type { RequestHandler } from './$types.js';

export const GET:RequestHandler=({locals,params})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  const manifest=getUserPluginManifest(params.id);
  if(!manifest)return json({error:'Plugin was not found.'},{status:404});
  return new Response(JSON.stringify(manifest,null,2),{
    headers:{
      'content-type':'application/json; charset=utf-8',
      'content-disposition':'attachment; filename="maxer-plugin.json"',
      'cache-control':'no-store',
      'x-content-type-options':'nosniff'
    }
  });
};
