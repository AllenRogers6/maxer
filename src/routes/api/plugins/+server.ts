import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createUserPlugin, listUserPlugins, type PluginRules } from '#lib/server/plugins.js';
import type { RequestHandler } from './$types.js';

const rulesSchema=z.object({
  matchTerms:z.array(z.string().trim().min(2).max(60)).max(20),
  excludeTerms:z.array(z.string().trim().min(2).max(60)).max(20),
  scoreAdjustment:z.number().int().min(-20).max(20),
  badge:z.string().trim().max(32),
  categorySlugs:z.array(z.string().regex(/^[a-z0-9-]{1,60}$/)).max(5)
}).strict();
const schema=z.object({name:z.string().trim().min(1).max(80),version:z.string().trim().min(1).max(32),description:z.string().max(500),rules:rulesSchema}).strict();
export const GET:RequestHandler=({locals})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  return json({plugins:listUserPlugins(),capabilities:['search.score.adjust','jobs.badge.add','jobs.categories.assign']});
};
export const POST:RequestHandler=async({locals,request})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  let body:unknown;try{body=await request.json()}catch{return json({error:'Invalid request body.'},{status:400})}
  const parsed=schema.safeParse(body);if(!parsed.success)return json({error:'Plugin manifest or rules are invalid.'},{status:400});
  try{return json({ok:true,...createUserPlugin(parsed.data as {name:string;version:string;description:string;rules:PluginRules})},{status:201})}
  catch(error){return json({error:error instanceof Error?error.message:'Plugin could not be installed.'},{status:409})}
};
