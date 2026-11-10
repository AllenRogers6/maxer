import { randomUUID } from 'node:crypto';
import { sqlite } from '../db';
import { canonicalJobKey,scoreJob } from './scoring';
import { fetchSourceJobs } from './sources';
import type { JobPreferences,SourceConfig,SourceJob } from './types';

function getPreferences(userId:number):JobPreferences {
  const row=sqlite.prepare('SELECT * FROM preferences WHERE user_id=?').get(userId) as
    {location_text:string;employment_types_json:string;work_arrangements_json:string;include_remote:number;
     include_temporary:number;include_contract:number;minimum_pay_cents:number|null}|undefined;
  if(!row) throw new Error('Search preferences have not been initialized.');
  const parse=(value:string,fallback:string[])=>{
    try{const result:unknown=JSON.parse(value);return Array.isArray(result)&&result.every((item)=>typeof item==='string')?result as string[]:fallback;}
    catch{return fallback;}
  };
  return {locationText:row.location_text,employmentTypes:parse(row.employment_types_json,['fulltime','parttime']),
    workArrangements:parse(row.work_arrangements_json,['onsite','hybrid']),includeRemote:Boolean(row.include_remote),
    includeTemporary:Boolean(row.include_temporary),includeContract:Boolean(row.include_contract),minimumPayCents:row.minimum_pay_cents};
}
export function recalculateMatches(userId:number):number {
  const preferences=getPreferences(userId);
  const rows=sqlite.prepare(`SELECT j.id,j.title,j.company,j.location,j.employment_type,j.work_arrangement,
    j.description,j.apply_url,j.source_posted_at,r.external_id,r.source_url
    FROM jobs j INNER JOIN job_source_records r ON r.job_id=j.id
    INNER JOIN sources s ON s.id=r.source_id WHERE s.user_id=? GROUP BY j.id`).all(userId) as Array<{
      id:string;title:string;company:string;location:string|null;employment_type:string|null;work_arrangement:string|null;
      description:string|null;apply_url:string|null;source_posted_at:number|null;external_id:string;source_url:string
    }>;
  const upsert=sqlite.prepare(`INSERT INTO job_matches
    (user_id,job_id,score,breakdown_json,reasons_json,concerns_json,scoring_version,evaluated_at)
    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user_id,job_id) DO UPDATE SET score=excluded.score,
      breakdown_json=excluded.breakdown_json,reasons_json=excluded.reasons_json,concerns_json=excluded.concerns_json,
      scoring_version=excluded.scoring_version,evaluated_at=excluded.evaluated_at`);
  const remove=sqlite.prepare('DELETE FROM job_matches WHERE user_id=? AND job_id=?');
  const now=Date.now();
  sqlite.transaction(()=>{
    for(const row of rows){
      const job:SourceJob={
        externalId:row.external_id,title:row.title,company:row.company,location:row.location,
        employmentType:row.employment_type==='fulltime'||row.employment_type==='parttime'||row.employment_type==='contract'?row.employment_type:null,
        workArrangement:row.work_arrangement==='onsite'||row.work_arrangement==='hybrid'||row.work_arrangement==='remote'?row.work_arrangement:null,
        description:row.description,sourceUrl:row.source_url,applyUrl:row.apply_url,postedAt:row.source_posted_at
      };
      const match=scoreJob(job,preferences);
      if(match.excluded) remove.run(userId,row.id);
      else upsert.run(userId,row.id,match.score,JSON.stringify(match.breakdown),JSON.stringify(match.reasons),JSON.stringify(match.concerns),'1.0.0',now);
    }
  })();
  return rows.length;
}
export async function runSearch(userId:number):Promise<{runId:string;resultCount:number;sourceCount:number;errors:string[]}> {
  const runId=randomUUID(),startedAt=Date.now();
  sqlite.prepare('INSERT INTO search_runs (id,user_id,status,started_at) VALUES (?,?,?,?)').run(runId,userId,'running',startedAt);
  const sourceRows=sqlite.prepare("SELECT * FROM sources WHERE user_id=? AND enabled=1 AND type IN ('greenhouse','lever') ORDER BY created_at").all(userId) as SourceConfig[];
  const preferences=getPreferences(userId),errors:string[]=[];
  let resultCount=0,successfulSources=0;
  for(const source of sourceRows){
    try{
      const found=await fetchSourceJobs(source),now=Date.now();
      const upsertJob=sqlite.prepare(`INSERT INTO jobs
        (id,canonical_key,title,company,location,employment_type,work_arrangement,description,apply_url,source_posted_at,
        first_seen_at,last_seen_at,last_verified_at,status,created_at,updated_at)
        VALUES (@id,@canonicalKey,@title,@company,@location,@employmentType,@workArrangement,@description,@applyUrl,@postedAt,
        @now,@now,@now,'active',@now,@now)
        ON CONFLICT(canonical_key) DO UPDATE SET title=excluded.title,company=excluded.company,location=excluded.location,
          employment_type=COALESCE(excluded.employment_type,jobs.employment_type),
          work_arrangement=COALESCE(excluded.work_arrangement,jobs.work_arrangement),
          description=COALESCE(excluded.description,jobs.description),apply_url=COALESCE(excluded.apply_url,jobs.apply_url),
          source_posted_at=COALESCE(excluded.source_posted_at,jobs.source_posted_at),
          last_seen_at=excluded.last_seen_at,last_verified_at=excluded.last_verified_at,status='active',updated_at=excluded.updated_at`);
      const selectJob=sqlite.prepare('SELECT id FROM jobs WHERE canonical_key=?');
      const upsertSource=sqlite.prepare(`INSERT INTO job_source_records
        (id,job_id,source_id,external_id,source_url,apply_url,retrieved_at) VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(source_id,external_id) DO UPDATE SET job_id=excluded.job_id,source_url=excluded.source_url,
          apply_url=excluded.apply_url,retrieved_at=excluded.retrieved_at`);
      const upsertMatch=sqlite.prepare(`INSERT INTO job_matches
        (user_id,job_id,score,breakdown_json,reasons_json,concerns_json,scoring_version,evaluated_at)
        VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user_id,job_id) DO UPDATE SET score=excluded.score,
          breakdown_json=excluded.breakdown_json,reasons_json=excluded.reasons_json,
          concerns_json=excluded.concerns_json,scoring_version=excluded.scoring_version,evaluated_at=excluded.evaluated_at`);
      sqlite.transaction(()=>{
        for(const job of found){
          if(!job.title.trim()||!job.company.trim()) continue;
          const canonicalKey=canonicalJobKey(job);
          upsertJob.run({id:randomUUID(),canonicalKey,title:job.title,company:job.company,location:job.location,
            employmentType:job.employmentType,workArrangement:job.workArrangement,description:job.description,
            applyUrl:job.applyUrl,postedAt:job.postedAt,now});
          const existing=selectJob.get(canonicalKey) as {id:string}|undefined;
          if(!existing) continue;
          upsertSource.run(randomUUID(),existing.id,source.id,job.externalId,job.sourceUrl,job.applyUrl,now);
          const match=scoreJob(job,preferences);
          if(match.excluded) sqlite.prepare('DELETE FROM job_matches WHERE user_id=? AND job_id=?').run(userId,existing.id);
          else{
            upsertMatch.run(userId,existing.id,match.score,JSON.stringify(match.breakdown),JSON.stringify(match.reasons),JSON.stringify(match.concerns),'1.0.0',now);
            resultCount++;
          }
        }
      })();
      sqlite.prepare('UPDATE sources SET last_success_at=?,last_error=NULL WHERE id=?').run(Date.now(),source.id);
      successfulSources++;
    }catch(error){
      const message=error instanceof Error?error.message:'Unknown source error.';
      const safeMessage=message.replace(/[\r\n]/g,' ').slice(0,300);
      errors.push(source.name+': '+safeMessage);
      sqlite.prepare('UPDATE sources SET last_error=? WHERE id=?').run(safeMessage,source.id);
    }
  }
  const status=errors.length===0?'completed':successfulSources>0?'partial':'failed';
  sqlite.prepare('UPDATE search_runs SET status=?,completed_at=?,results_count=?,error_summary=? WHERE id=?')
    .run(status,Date.now(),resultCount,errors.join(' | ').slice(0,1000)||null,runId);
  return {runId,resultCount,sourceCount:successfulSources,errors};
}
