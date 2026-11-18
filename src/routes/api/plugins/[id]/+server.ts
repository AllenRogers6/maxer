import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getSearchPreferences, updateSearchPreferences } from '#lib/server/jobs.js';
import { applyPluginsToStoredJobs, deleteUserPlugin, updateUserPlugin, PLUGIN_PERMISSION_IDS, type PluginRules, type PluginPermission } from '#lib/server/plugins.js';
import type { RequestHandler } from './$types.js';

const rulesSchema=z.object({
  matchTerms:z.array(z.string().trim().min(2).max(60)).max(20),
  excludeTerms:z.array(z.string().trim().min(2).max(60)).max(20),
  scoreAdjustment:z.number().int().min(-20).max(20),
  badge:z.string().trim().max(32),
  categorySlugs:z.array(z.string().regex(/^[a-z0-9-]{1,60}$/)).max(5)
}).strict();
const schema=z.object({name:z.string().trim().min(1).max(80),version:z.string().trim().min(1).max(32),description:z.string().max(500),rules:rulesSchema,enabled:z.boolean().optional(),sourceCode:z.string().max(32768).optional(),permissions:z.array(z.enum(PLUGIN_PERMISSION_IDS)).max(PLUGIN_PERMISSION_IDS.length).optional()}).strict();
export const PATCH:RequestHandler=async({locals,params,request})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  let body:unknown;try{body=await request.json()}catch{return json({error:'Invalid request body.'},{status:400})}
  const parsed=schema.safeParse(body);if(!parsed.success)return json({error:'Plugin settings or rules are invalid.'},{status:400});
  try{
    if(!updateUserPlugin(params.id,parsed.data as {name:string;version:string;description:string;rules:PluginRules;enabled?:boolean;sourceCode?:string;permissions?:PluginPermission[]}))return json({error:'Plugin was not found.'},{status:404});
    updateSearchPreferences(getSearchPreferences());
    applyPluginsToStoredJobs(20000);
    return json({ok:true});
  }catch(error){return json({error:error instanceof Error?error.message:'Plugin could not be updated.'},{status:409})}
};
export const DELETE:RequestHandler=({locals,params})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  if(!deleteUserPlugin(params.id))return json({error:'Plugin was not found.'},{status:404});
  updateSearchPreferences(getSearchPreferences());
  applyPluginsToStoredJobs(20000);
  return json({ok:true});
};
