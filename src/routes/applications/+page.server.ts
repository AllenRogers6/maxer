import { fail } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { sqlite } from '$lib/server/db';
import type { Actions,PageServerLoad } from './$types';

interface ApplicationRow{id:string;title:string;company:string;location:string|null;status:string;follow_up_at:number|null;applied_at:number|null;notes:string|null;updated_at:number;}
const statuses=['saved','preparing','ready','applied','assessment','interview_requested','interview_scheduled','offer','rejected','withdrawn','closed'];
export const load:PageServerLoad=()=>({
  applications:sqlite.prepare(`SELECT a.*,j.title,j.company,j.location FROM applications a
    INNER JOIN jobs j ON j.id=a.job_id WHERE a.user_id=1
    ORDER BY CASE WHEN a.follow_up_at IS NULL THEN 1 ELSE 0 END,a.follow_up_at ASC,a.updated_at DESC`).all() as ApplicationRow[]
});
export const actions:Actions={
  update:async({request})=>{
    const form=await request.formData(),id=String(form.get('id')??''),status=String(form.get('status')??'');
    const notes=String(form.get('notes')??'').slice(0,3000),followUpRaw=String(form.get('followUp')??'');
    if(!/^[0-9a-f-]{36}$/i.test(id)||!statuses.includes(status)) return fail(400,{error:'Invalid application update.'});
    let followUpAt:number|null=null;
    if(followUpRaw){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(followUpRaw)) return fail(400,{error:'Invalid follow-up date.'});
      followUpAt=Date.parse(followUpRaw+'T12:00:00');
      if(!Number.isFinite(followUpAt)) return fail(400,{error:'Invalid follow-up date.'});
    }
    const now=Date.now(),existing=sqlite.prepare('SELECT status FROM applications WHERE id=? AND user_id=1').get(id) as {status:string}|undefined;
    if(!existing) return fail(404,{error:'Application not found.'});
    sqlite.transaction(()=>{
      sqlite.prepare("UPDATE applications SET status=?,applied_at=CASE WHEN ?='applied' AND applied_at IS NULL THEN ? ELSE applied_at END,follow_up_at=?,notes=?,updated_at=? WHERE id=? AND user_id=1")
        .run(status,status,now,followUpAt,notes,now,id);
      if(existing.status!==status) sqlite.prepare('INSERT INTO application_events (id,application_id,from_status,to_status,created_at) VALUES (?,?,?,?,?)')
        .run(randomUUID(),id,existing.status,status,now);
    })();
    return {updated:true};
  }
};
