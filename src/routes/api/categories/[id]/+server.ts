import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { deleteCategory, updateCategory } from '#lib/server/categories.js';
import type { RequestHandler } from './$types.js';

const schema=z.object({name:z.string().trim().min(1).max(60),color:z.string().regex(/^#[0-9a-fA-F]{6}$/)}).strict();
export const PATCH:RequestHandler=async({locals,params,request})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  let body:unknown;try{body=await request.json()}catch{return json({error:'Invalid request body.'},{status:400})}
  const parsed=schema.safeParse(body);if(!parsed.success)return json({error:'Invalid category details.'},{status:400});
  try{return updateCategory(params.id,parsed.data)?json({ok:true}):json({error:'Category was not found or is built in.'},{status:404})}
  catch(error){return json({error:error instanceof Error?error.message:'Category could not be updated.'},{status:400})}
};
export const DELETE:RequestHandler=({locals,params})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  return deleteCategory(params.id)?json({ok:true}):json({error:'Category was not found or is built in.'},{status:404});
};
