import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createUserPlugin, listUserPlugins, PLUGIN_PERMISSION_IDS, type PluginRules, type PluginPermission } from '#lib/server/plugins.js';
import type { RequestHandler } from './$types.js';

const rulesSchema=z.object({
  matchTerms:z.array(z.string().trim().min(2).max(60)).max(20),
  excludeTerms:z.array(z.string().trim().min(2).max(60)).max(20),
  scoreAdjustment:z.number().int().min(-20).max(20),
  badge:z.string().trim().max(32),
  categorySlugs:z.array(z.string().regex(/^[a-z0-9-]{1,60}$/)).max(5)
}).strict();
const permissionsSchema=z.array(z.enum(PLUGIN_PERMISSION_IDS)).max(PLUGIN_PERMISSION_IDS.length).optional();
const schema=z.object({manifestVersion:z.literal(1).optional(),name:z.string().trim().min(1).max(80),version:z.string().trim().min(1).max(32),description:z.string().max(500),rules:rulesSchema,sourceCode:z.string().max(32768).optional(),permissions:permissionsSchema}).strict();
export const GET:RequestHandler=({locals})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  return json({plugins:listUserPlugins(),capabilities:['search.score.adjust','jobs.badge.add','jobs.categories.assign','ui.pages','jobs.decorate','jobs.read','jobs.modify','applications.read','storage','ui.notifications','ui.navigation'],runtime:'isolated-browser-v1'});
};
export const POST:RequestHandler=async({locals,request})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  let body:unknown;try{body=await request.json()}catch{return json({error:'Invalid request body.'},{status:400})}
  const parsed=schema.safeParse(body);if(!parsed.success)return json({error:'Plugin manifest or rules are invalid.'},{status:400});
  try{return json({ok:true,...createUserPlugin(parsed.data as {name:string;version:string;description:string;rules:PluginRules;sourceCode?:string;permissions?:PluginPermission[]})},{status:201})}
  catch(error){return json({error:error instanceof Error?error.message:'Plugin could not be installed.'},{status:409})}
};
