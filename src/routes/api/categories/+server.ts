import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createCategory, listCategories } from '#lib/server/categories.js';
import type { RequestHandler } from './$types.js';

const schema=z.object({name:z.string().trim().min(1).max(60),color:z.string().regex(/^#[0-9a-fA-F]{6}$/)}).strict();
export const GET:RequestHandler=({locals})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  return json({categories:listCategories()});
};
export const POST:RequestHandler=async({locals,request})=>{
  if(!locals.ownerId)return json({error:'Authentication required.'},{status:401});
  let body:unknown;try{body=await request.json()}catch{return json({error:'Invalid request body.'},{status:400})}
  const parsed=schema.safeParse(body);if(!parsed.success)return json({error:'Enter a category name and valid color.'},{status:400});
  try{return json({ok:true,...createCategory(parsed.data)},{status:201})}
  catch(error){return json({error:error instanceof Error?error.message:'Category could not be created.'},{status:409})}
};
