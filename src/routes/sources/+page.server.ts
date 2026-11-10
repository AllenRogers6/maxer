import { fail } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { sqlite } from '$lib/server/db';
import { runSearch } from '$lib/server/jobs/service';
import type { Actions,PageServerLoad } from './$types';

interface SourceRow{id:string;type:'greenhouse'|'lever';name:string;board_id:string;enabled:number;last_success_at:number|null;last_error:string|null;}
const sourceSchema=z.object({
  type:z.enum(['greenhouse','lever']),name:z.string().trim().min(1).max(120),
  boardId:z.string().trim().min(1).max(100).regex(/^[a-zA-Z0-9._-]+$/)
});
export const load:PageServerLoad=()=>({
  sources:sqlite.prepare("SELECT * FROM sources WHERE user_id=1 AND type IN ('greenhouse','lever') ORDER BY created_at DESC").all() as SourceRow[]
});
export const actions:Actions={
  add:async({request})=>{
    const form=await request.formData();
    const parsed=sourceSchema.safeParse({type:form.get('type'),name:form.get('name'),boardId:form.get('boardId')});
    if(!parsed.success) return fail(400,{error:'Enter a valid employer name and board identifier.'});
    try{sqlite.prepare('INSERT INTO sources (id,user_id,type,name,board_id,enabled,created_at) VALUES (?,1,?,?,?,1,?)')
      .run(randomUUID(),parsed.data.type,parsed.data.name,parsed.data.boardId,Date.now());}
    catch{return fail(409,{error:'That employer board is already configured.'});}
    return {added:true};
  },
  remove:async({request})=>{
    const form=await request.formData(),id=String(form.get('id')??'');
    if(!/^[0-9a-f-]{36}$/i.test(id)) return fail(400,{error:'Invalid source.'});
    sqlite.prepare("DELETE FROM sources WHERE id=? AND user_id=1 AND type IN ('greenhouse','lever')").run(id);
    return {removed:true};
  },
  toggle:async({request})=>{
    const form=await request.formData(),id=String(form.get('id')??'');
    if(!/^[0-9a-f-]{36}$/i.test(id)) return fail(400,{error:'Invalid source.'});
    sqlite.prepare("UPDATE sources SET enabled=CASE WHEN enabled=1 THEN 0 ELSE 1 END WHERE id=? AND user_id=1 AND type IN ('greenhouse','lever')").run(id);
    return {toggled:true};
  },
  search:async()=>({search:await runSearch(1)})
};
