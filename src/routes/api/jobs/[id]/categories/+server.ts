import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getJobCategoryIds, setUserJobCategories } from '#lib/server/categories.js';
import type { RequestHandler } from './$types.js';

const schema=z.object({categoryIds:z.array(z.string().uuid()).max(12)}).strict();
export const GET:RequestHandler=({locals,params})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  return json({categoryIds:getJobCategoryIds(params.id,true)});
};
export const PUT:RequestHandler=async({locals,params,request})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  let body:unknown;try{body=await request.json()}catch{return json({error:'Invalid request body.'},{status:400})}
  const parsed=schema.safeParse(body);if(!parsed.success)return json({error:'Select up to 12 valid categories.'},{status:400});
  try{return setUserJobCategories(params.id,parsed.data.categoryIds)?json({ok:true,categoryIds:getJobCategoryIds(params.id,true)}):json({error:'Job was not found.'},{status:404})}
  catch(error){return json({error:error instanceof Error?error.message:'Categories could not be assigned.'},{status:400})}
};
