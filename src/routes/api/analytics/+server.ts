import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getAnalyticsSnapshot, trackAnalyticsEvent } from '#lib/server/analytics.js';
import type { RequestHandler } from './$types.js';

const eventSchema=z.object({
  type:z.enum(['job_view','job_saved','job_application_created','job_apply_opened']),
  jobId:z.string().uuid().nullable().optional(),
  origin:z.string().trim().max(80).optional()
}).strict();

export const GET:RequestHandler=({locals})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  return json({analytics:getAnalyticsSnapshot()});
};
export const POST:RequestHandler=async({locals,request})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  let body:unknown;
  try{body=await request.json()}catch{return json({error:'Invalid request body.'},{status:400})}
  const parsed=eventSchema.safeParse(body);
  if(!parsed.success)return json({error:'Invalid analytics event.'},{status:400});
  try{trackAnalyticsEvent(parsed.data.type,parsed.data.jobId??null,{origin:parsed.data.origin??'ui'});return json({ok:true},{status:202})}
  catch{return json({error:'Event could not be recorded.'},{status:400})}
};
