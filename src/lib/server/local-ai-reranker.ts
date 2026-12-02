import { getDatabase } from './db/index.js';
import { completeLocalAi, getLocalAiSettings, isLocalAiReady } from './local-ai.js';

export async function rerankTopJobsLocally(jobIds: readonly string[]) {
  const ids=[...new Set(jobIds)];
  if(!ids.length||ids.length>50||ids.length!==jobIds.length) throw new Error('Select between 1 and 50 unique jobs to rerank.');
  const preference=getDatabase().sqlite.prepare('SELECT recommendation_reranker_enabled AS enabled FROM preferences WHERE id=1').get() as {enabled:number}|undefined;
  if(!preference?.enabled) throw new Error('The optional local reranker is disabled in Preferences.');
  const settings=getLocalAiSettings();
  if(!settings.enabled||settings.provider!=='local'||!isLocalAiReady()) throw new Error('Enable and start the local language model before reranking.');
  const rows=getDatabase().sqlite.prepare('SELECT id,title,employer_name AS employerName,location_text AS locationText,description_text AS descriptionText FROM job_postings WHERE id IN ('+ids.map(()=>'?').join(',')+')')
    .all(...ids) as Array<{id:string;title:string;employerName:string;locationText:string|null;descriptionText:string|null}>;
  if(rows.length!==ids.length) throw new Error('One or more selected jobs are no longer available.');
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const ordered = ids.flatMap((id) => {
    const row = rowsById.get(id);
    return row ? [row] : [];
  });
  if (ordered.length !== ids.length) throw new Error('One or more selected jobs are no longer available.');
  const schema={
    type:'object',
    properties:{
      orderedIds:{type:'array',minItems:ids.length,maxItems:ids.length,items:{type:'string',enum:ids}}
    },
    required:['orderedIds'],
    additionalProperties:false
  };
  const content=await completeLocalAi([
    {role:'system',content:'Rerank only the provided job postings for relevance to the provided confirmed candidate profile and search intent. Do not assess qualification truth, infer legal eligibility, or invent evidence. Return every supplied job ID exactly once, in relevance order. You may only reorder the IDs; never add or remove one.'},
    {role:'user',content:JSON.stringify({profile: getRerankerProfileSummary(),jobs:ordered.map((job)=>({
      id:job.id,title:job.title,employer:job.employerName,location:job.locationText,
      description:(job.descriptionText??'').slice(0,2200)
    }))})}
  ],schema);
  const parsed:unknown=JSON.parse(content);
  const orderedIds=parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?(parsed as {orderedIds?:unknown}).orderedIds:null;
  if(!Array.isArray(orderedIds)||orderedIds.length!==ids.length||orderedIds.some((id)=>typeof id!=='string'||!ids.includes(id))||new Set(orderedIds).size!==ids.length) {
    throw new Error('The local reranker returned an invalid ordering. Original job order was not changed.');
  }
  return {orderedIds:orderedIds as string[],model:settings.modelId,rerankedCount:ids.length,source:'local-model' as const};
}

function parseRerankerStringList(value: string | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 30) : [];
  } catch {
    return [];
  }
}

function getRerankerProfileSummary(): Record<string,string> {
  const client=getDatabase().sqlite;
  const row=client.prepare('SELECT profile_json AS profileJson FROM resume_profiles WHERE id=1 AND confirmed_at IS NOT NULL').get() as {profileJson:string}|undefined;
  const preferences=client.prepare('SELECT search_query AS searchQuery,target_titles_json AS targetTitles,required_keywords_json AS requiredKeywords,preferred_keywords_json AS preferredKeywords FROM preferences WHERE id=1').get() as {searchQuery:string;targetTitles:string;requiredKeywords:string;preferredKeywords:string}|undefined;
  let profile:Record<string,unknown>={};
  try { const parsed:unknown=JSON.parse(row?.profileJson??'{}'); if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed)) profile=parsed as Record<string,unknown>; } catch { /* Use an empty confirmed-profile context. */ }
  const result:Record<string,string>={
    searchIntent:(preferences?.searchQuery??'').slice(0,500),
    targetTitles:parseRerankerStringList(preferences?.targetTitles).join(', ').slice(0,1000),
    requiredKeywords:parseRerankerStringList(preferences?.requiredKeywords).join(', ').slice(0,1000),
    preferredKeywords:parseRerankerStringList(preferences?.preferredKeywords).join(', ').slice(0,1000)
  };
  for(const key of ['summary','skills','experience','education','certifications','projects']) {
    const value=profile[key];
    if(typeof value==='string') result[key]=value.slice(0,2500);
    else if(Array.isArray(value)) result[key]=value.map((item)=>typeof item==='string'?item:item&&typeof item==='object'?Object.values(item as Record<string,unknown>).filter((part)=>typeof part==='string').join(' '):'').filter(Boolean).join('\n').slice(0,2500);
  }
  return result;
}
