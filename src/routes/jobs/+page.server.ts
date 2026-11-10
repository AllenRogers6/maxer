import { fail } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { sqlite } from '$lib/server/db';
import { canonicalJobKey,scoreJob } from '$lib/server/jobs/scoring';
import type { JobPreferences,SourceJob } from '$lib/server/jobs/types';
import type { Actions,PageServerLoad } from './$types';

interface JobRow{
  id:string;title:string;company:string;location:string|null;employment_type:string|null;work_arrangement:string|null;
  description:string|null;apply_url:string|null;source_posted_at:number|null;last_verified_at:number|null;
  job_status:string;source_names:string|null;score:number;breakdown_json:string;reasons_json:string;
  concerns_json:string;disposition:string|null;
}
function loadPreferences():JobPreferences{
  const row=sqlite.prepare('SELECT * FROM preferences WHERE user_id=1').get() as
    {location_text:string;employment_types_json:string;work_arrangements_json:string;include_remote:number;
     include_temporary:number;include_contract:number;minimum_pay_cents:number|null};
  const parse=(value:string,fallback:string[])=>{
    try{const result:unknown=JSON.parse(value);return Array.isArray(result)&&result.every((item)=>typeof item==='string')?result as string[]:fallback;}
    catch{return fallback;}
  };
  return {locationText:row.location_text,employmentTypes:parse(row.employment_types_json,['fulltime','parttime']),
    workArrangements:parse(row.work_arrangements_json,['onsite','hybrid']),includeRemote:Boolean(row.include_remote),
    includeTemporary:Boolean(row.include_temporary),includeContract:Boolean(row.include_contract),minimumPayCents:row.minimum_pay_cents};
}
export const load:PageServerLoad=({url})=>{
  const state=url.searchParams.get('state');
  const filter=state==='saved'?"AND d.state='saved'":"AND COALESCE(d.state,'') <> 'hidden'";
  const query=`SELECT j.id,j.title,j.company,j.location,j.employment_type,j.work_arrangement,j.description,j.apply_url,
    j.source_posted_at,j.last_verified_at,j.status AS job_status,
    (SELECT group_concat(DISTINCT s.name) FROM job_source_records r JOIN sources s ON s.id=r.source_id WHERE r.job_id=j.id) AS source_names,
    m.score,m.breakdown_json,m.reasons_json,m.concerns_json,d.state AS disposition
    FROM job_matches m INNER JOIN jobs j ON j.id=m.job_id
    LEFT JOIN dispositions d ON d.user_id=m.user_id AND d.job_id=m.job_id
    WHERE m.user_id=1 ${filter} ORDER BY m.score DESC,j.last_seen_at DESC LIMIT 200`;
  return {jobs:sqlite.prepare(query).all() as JobRow[],savedOnly:state==='saved'};
};
export const actions:Actions={
  manual:async({request})=>{
    const form=await request.formData();
    const title=String(form.get('title')??'').trim(),company=String(form.get('company')??'').trim();
    const location=String(form.get('location')??'').trim(),urlValue=String(form.get('url')??'').trim();
    const description=String(form.get('description')??'').trim().slice(0,20000);
    const type=String(form.get('employmentType')??''),arrangement=String(form.get('workArrangement')??'');
    if(!title||title.length>300||!company||company.length>200||location.length>500) return fail(400,{error:'Enter a job title and employer. Check the field lengths.'});
    let safeUrl:URL;try{safeUrl=new URL(urlValue);}catch{return fail(400,{error:'Enter a valid HTTPS job posting URL.'});}
    if(safeUrl.protocol!=='https:'||safeUrl.username||safeUrl.password) return fail(400,{error:'Only HTTPS job posting links are supported.'});
    if(!['','fulltime','parttime','contract'].includes(type)||!['','onsite','hybrid','remote'].includes(arrangement)) return fail(400,{error:'Invalid employment details.'});
    const source=sqlite.prepare("SELECT id FROM sources WHERE user_id=1 AND type='manual' LIMIT 1").get() as {id:string}|undefined;
    if(!source) return fail(500,{error:'Manual capture source is not initialized.'});
    const now=Date.now(),externalId=randomUUID();
    const job:SourceJob={externalId,title,company,location:location||null,
      employmentType:type?type as SourceJob['employmentType']:null,
      workArrangement:arrangement?arrangement as SourceJob['workArrangement']:null,
      description:description||null,sourceUrl:safeUrl.href,applyUrl:safeUrl.href,postedAt:null};
    const key=canonicalJobKey(job),match=scoreJob(job,loadPreferences()),id=randomUUID();
    sqlite.transaction(()=>{
      sqlite.prepare(`INSERT INTO jobs (id,canonical_key,title,company,location,employment_type,work_arrangement,description,apply_url,
        first_seen_at,last_seen_at,status,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,'unknown',?,?)
        ON CONFLICT(canonical_key) DO UPDATE SET title=excluded.title,company=excluded.company,
          location=COALESCE(excluded.location,jobs.location),employment_type=COALESCE(excluded.employment_type,jobs.employment_type),
          work_arrangement=COALESCE(excluded.work_arrangement,jobs.work_arrangement),
          description=COALESCE(excluded.description,jobs.description),apply_url=excluded.apply_url,
          last_seen_at=excluded.last_seen_at,updated_at=excluded.updated_at`)
        .run(id,key,title,company,location||null,type||null,arrangement||null,description||null,safeUrl.href,now,now,now,now);
      const stored=sqlite.prepare('SELECT id FROM jobs WHERE canonical_key=?').get(key) as {id:string};
      sqlite.prepare(`INSERT INTO job_source_records (id,job_id,source_id,external_id,source_url,apply_url,retrieved_at)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT(source_id,external_id) DO UPDATE SET
          job_id=excluded.job_id,source_url=excluded.source_url,apply_url=excluded.apply_url,retrieved_at=excluded.retrieved_at`)
        .run(randomUUID(),stored.id,source.id,externalId,safeUrl.href,safeUrl.href,now);
      if(match.excluded) sqlite.prepare('DELETE FROM job_matches WHERE user_id=1 AND job_id=?').run(stored.id);
      else sqlite.prepare(`INSERT INTO job_matches (user_id,job_id,score,breakdown_json,reasons_json,concerns_json,scoring_version,evaluated_at)
        VALUES (1,?,?,?,?,?,'1.0.0',?) ON CONFLICT(user_id,job_id) DO UPDATE SET
        score=excluded.score,breakdown_json=excluded.breakdown_json,reasons_json=excluded.reasons_json,
        concerns_json=excluded.concerns_json,scoring_version=excluded.scoring_version,evaluated_at=excluded.evaluated_at`)
        .run(stored.id,match.score,JSON.stringify(match.breakdown),JSON.stringify(match.reasons),JSON.stringify(match.concerns),now);
      sqlite.prepare('INSERT INTO audit_events (id,user_id,action,entity_type,entity_id,created_at) VALUES (?,1,?,?,?,?)')
        .run(randomUUID(),'job.manual_added','job',stored.id,now);
    })();
    return match.excluded?{added:true,excluded:match.excluded}:{added:true};
  },
  disposition:async({request})=>{
    const form=await request.formData(),id=String(form.get('jobId')??''),state=String(form.get('state')??'');
    if(!/^[0-9a-f-]{36}$/i.test(id)||!['saved','hidden','seen'].includes(state)) return fail(400,{error:'Invalid job action.'});
    sqlite.prepare('INSERT INTO dispositions (user_id,job_id,state,updated_at) VALUES (1,?,?,?) ON CONFLICT(user_id,job_id) DO UPDATE SET state=excluded.state,updated_at=excluded.updated_at').run(id,state,Date.now());
    return {updated:true};
  },
  track:async({request})=>{
    const form=await request.formData(),id=String(form.get('jobId')??'');
    if(!/^[0-9a-f-]{36}$/i.test(id)) return fail(400,{error:'Invalid job.'});
    const now=Date.now();
    try{
      const applicationId=randomUUID();
      sqlite.transaction(()=>{
        sqlite.prepare("INSERT INTO applications (id,user_id,job_id,status,created_at,updated_at) VALUES (?,1,?,'saved',?,?)").run(applicationId,id,now,now);
        sqlite.prepare('INSERT INTO application_events (id,application_id,to_status,created_at) VALUES (?,?,?,?)').run(randomUUID(),applicationId,'saved',now);
        sqlite.prepare("INSERT INTO dispositions (user_id,job_id,state,updated_at) VALUES (1,?,'saved',?) ON CONFLICT(user_id,job_id) DO UPDATE SET state='saved',updated_at=excluded.updated_at").run(id,now);
      })();
    }catch{return fail(409,{error:'An application is already being tracked for this job.'});}
    return {tracked:true};
  }
};
