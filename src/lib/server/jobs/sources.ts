import { z } from 'zod';
import type { SourceConfig,SourceJob } from './types';

const trustedPostingUrl=z.string().url().refine((value)=>{
  try {
    const url=new URL(value);
    return url.protocol==='https:'&&(url.hostname==='greenhouse.io'||url.hostname.endsWith('.greenhouse.io')||url.hostname==='lever.co'||url.hostname.endsWith('.lever.co'));
  } catch {return false;}
});
const GreenhouseResponse=z.object({jobs:z.array(z.object({
  id:z.union([z.number(),z.string()]),title:z.string(),updated_at:z.string().optional().nullable(),
  location:z.object({name:z.string()}).optional().nullable(),absolute_url:trustedPostingUrl,content:z.string().optional().nullable()
}))});
const LeverResponse=z.array(z.object({
  id:z.string(),text:z.string(),hostedUrl:trustedPostingUrl.optional().nullable(),
  applyUrl:trustedPostingUrl.optional().nullable(),descriptionPlain:z.string().optional().nullable(),
  createdAt:z.number().optional().nullable(),
  categories:z.object({location:z.string().optional().nullable(),commitment:z.string().optional().nullable()}).optional().nullable(),
  workplaceType:z.string().optional().nullable()
}));
async function readJson(url:string):Promise<unknown> {
  const response=await fetch(url,{signal:AbortSignal.timeout(15_000),headers:{accept:'application/json'},redirect:'error'});
  if(!response.ok) throw new Error('Source returned HTTP '+response.status+'.');
  if(!response.body) throw new Error('Source returned an empty response.');
  const reader=response.body.getReader();const chunks:Uint8Array[]=[];let total=0;
  try {
    while(true) {
      const {done,value}=await reader.read();if(done) break;
      total+=value.byteLength;
      if(total>4_000_000){await reader.cancel();throw new Error('Source response exceeded the 4 MB limit.');}
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  const bytes=new Uint8Array(total);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as unknown;}
  catch{throw new Error('Source returned invalid JSON.');}
}
function plainText(value:string|null|undefined):string|null {
  if(!value) return null;
  return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ')
    .replace(/<[^>]+>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"')
    .replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>')
    .replace(/\s+/g,' ').trim().slice(0,20_000)||null;
}
function employmentType(value:string|null|undefined):SourceJob['employmentType'] {
  const text=(value??'').toLowerCase();
  if(text.includes('full')) return 'fulltime';if(text.includes('part')) return 'parttime';
  if(text.includes('contract')||text.includes('freelance')) return 'contract';return null;
}
function workArrangement(value:string|null|undefined):SourceJob['workArrangement'] {
  const text=(value??'').toLowerCase();
  if(text.includes('remote')) return 'remote';if(text.includes('hybrid')) return 'hybrid';
  if(text.includes('on-site')||text.includes('onsite')||text.includes('on site')) return 'onsite';return null;
}
export async function fetchSourceJobs(source:SourceConfig):Promise<SourceJob[]> {
  if(!/^[a-zA-Z0-9._-]{1,100}$/.test(source.board_id)) throw new Error('Invalid employer board identifier.');
  if(source.type==='greenhouse') {
    const url='https://boards-api.greenhouse.io/v1/boards/'+encodeURIComponent(source.board_id)+'/jobs?content=true';
    const parsed=GreenhouseResponse.safeParse(await readJson(url));
    if(!parsed.success) throw new Error('Greenhouse returned an unexpected response format.');
    return parsed.data.jobs.map((job)=>({
      externalId:String(job.id),title:job.title.slice(0,300),company:source.name,
      location:job.location?.name?.slice(0,500)??null,employmentType:null,workArrangement:null,
      description:plainText(job.content),sourceUrl:job.absolute_url,applyUrl:job.absolute_url,
      postedAt:job.updated_at?Date.parse(job.updated_at)||null:null
    }));
  }
  if(source.type==='lever') {
    const url='https://api.lever.co/v0/postings/'+encodeURIComponent(source.board_id)+'?mode=json';
    const parsed=LeverResponse.safeParse(await readJson(url));
    if(!parsed.success) throw new Error('Lever returned an unexpected response format.');
    return parsed.data.slice(0,500).map((job)=>({
      externalId:job.id,title:job.text.slice(0,300),company:source.name,
      location:job.categories?.location?.slice(0,500)??null,
      employmentType:employmentType(job.categories?.commitment),workArrangement:workArrangement(job.workplaceType),
      description:plainText(job.descriptionPlain),sourceUrl:job.hostedUrl??job.applyUrl??url,
      applyUrl:job.applyUrl??job.hostedUrl??null,postedAt:job.createdAt??null
    }));
  }
  throw new Error('Unsupported source type.');
}
