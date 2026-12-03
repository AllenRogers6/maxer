import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createUserPlugin, listUserPlugins, type PluginRules, type PluginPermission } from '#lib/server/plugins.js';
import { pluginPermissionsSchema, pluginRulesSchema } from '#lib/plugins/validation.js';
import { getPluginStarter } from '#lib/plugins/starter-catalog.js';
import type { RequestHandler } from './$types.js';

const schema=z.object({manifestVersion:z.literal(1).optional(),name:z.string().trim().min(1).max(80),version:z.string().trim().min(1).max(32),description:z.string().max(500),rules:pluginRulesSchema,sourceCode:z.string().max(32768).optional(),permissions:pluginPermissionsSchema.optional()}).strict();
const starterSchema=z.object({starterId:z.enum(['entry-level-role-finder','apprenticeship-pathway-finder','remote-work-badges','application-pipeline-overview'])}).strict();
export const GET:RequestHandler=({locals})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  return json({plugins:listUserPlugins(),capabilities:['search.score.adjust','jobs.badge.add','jobs.categories.assign','ui.pages','jobs.decorate','jobs.read','jobs.modify','applications.read','planner.read','networking.read','storage','ui.notifications','ui.navigation'],runtime:'isolated-browser-v1'});
};
export const POST:RequestHandler=async({locals,request})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  let body:unknown;try{body=await request.json()}catch{return json({error:'Invalid request body.'},{status:400})}
  const starterInput=starterSchema.safeParse(body);
  if(starterInput.success){
    const starter=getPluginStarter(starterInput.data.starterId);
    if(!starter)return json({error:'Plugin starter was not found.'},{status:404});
    try{
      return json({ok:true,...createUserPlugin({
        name:starter.name,version:starter.version,description:starter.description,rules:starter.rules,
        sourceCode:starter.sourceCode,permissions:starter.permissions
      })},{status:201});
    }catch(error){return json({error:error instanceof Error?error.message:'Plugin starter could not be installed.'},{status:409})}
  }
  const parsed=schema.safeParse(body);if(!parsed.success)return json({error:'Plugin manifest, starter, or rules are invalid.'},{status:400});
  try{return json({ok:true,...createUserPlugin(parsed.data as {name:string;version:string;description:string;rules:PluginRules;sourceCode?:string;permissions?:PluginPermission[]})},{status:201})}
  catch(error){return json({error:error instanceof Error?error.message:'Plugin could not be installed.'},{status:409})}
};
