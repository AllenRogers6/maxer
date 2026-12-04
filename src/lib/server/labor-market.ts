import { parse } from 'parse5';
import { getDatabase } from './db/index.js';
import { getSearchPreferences } from './jobs.js';
import { recordSourceHttpHostResponse, waitForSourceHttpHost } from './source-http-cache.js';
import { fetchWorldBankLaborMarketSnapshot, type WorldBankLaborMarketSnapshot } from './world-labor-market.js';
import { fetchPinnedPublic } from './secure-public-fetch.js';
import { recordDiagnostic } from './diagnostics.js';

export const BLS_OCCUPATIONAL_PROJECTIONS_URL='https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm';
const BLS_OEWS_NATIONAL_URL='https://www.bls.gov/news.release/ocwage.t01.htm';
const MAX_RESPONSE_BYTES=3*1024*1024;
const REFRESH_LEASE_MS=15*60*1000;
const FAILURE_RETRY_MS=60*60*1000;
const ALLOWED_REFRESH_HOURS=new Set([6,12,24,168,720]);

interface HtmlNode { nodeName?:string; tagName?:string; value?:string; childNodes?:HtmlNode[]; }
export interface ProjectedOccupation {
  title:string; soc:string; employmentType:'Line item'; employment2025:number; employment2035:number;
  employmentChange:number; growthPercent:number|null; annualOpenings:number; medianAnnualWage:number|null;
  typicalEducation?:string|null; relatedWorkExperience?:string|null; typicalOnTheJobTraining?:string|null;
}
export interface MarketOccupation extends ProjectedOccupation { currentEmployment:number|null; annualMeanWage:number|null; }
export function selectUnderRadarOccupations(occupations:MarketOccupation[],fastestGrowthLimit=30):MarketOccupation[]{
  if(!occupations.length)return [];
  const fastestCodes=new Set(occupations
    .filter(item=>item.growthPercent!==null)
    .toSorted((a,b)=>(b.growthPercent??-Infinity)-(a.growthPercent??-Infinity))
    .slice(0,Math.max(0,Math.floor(fastestGrowthLimit)))
    .map(item=>item.soc));
  const byOpenings=[...occupations].toSorted((a,b)=>b.annualOpenings-a.annualOpenings);
  const openingThreshold=byOpenings[Math.floor(occupations.length*.25)]?.annualOpenings??0;
  return occupations.filter(item=>item.growthPercent!==null&&item.growthPercent>=0&&
    item.annualOpenings>=openingThreshold&&!fastestCodes.has(item.soc))
    .toSorted((a,b)=>b.annualOpenings-a.annualOpenings);
}
export interface BlsLaborMarketSnapshot {
  kind: 'bls';
  occupations:MarketOccupation[]; fastestGrowing:MarketOccupation[]; largestGains:MarketOccupation[];
  mostEmployed:MarketOccupation[]; mostOpenings:MarketOccupation[]; underRadar:MarketOccupation[]; projectionsSourceUrl:string; oewsSourceUrl:string;
  projectionsPublishedAt:string; oewsPublishedAt:string; employmentReferencePeriod:string;
  fetchedAt:string; nextRefreshAt:string; refreshHours:number; stale:boolean; lastError:string|null;
}
export type NationalLaborMarketSnapshot = BlsLaborMarketSnapshot | WorldBankLaborMarketSnapshot;
interface CacheRow { snapshot_json:string|null; fetched_at:string|null; next_refresh_at:string|null; refresh_lease_expires_at:string|null; last_error:string|null; }
let inFlight:Promise<void>|null=null;
let initialRefreshAttempted=false;

function descendants(node:HtmlNode,predicate:(candidate:HtmlNode)=>boolean):HtmlNode[]{
  const found=predicate(node)?[node]:[];
  for(const child of node.childNodes??[])found.push(...descendants(child,predicate));
  return found;
}
function nodeText(node:HtmlNode):string{
  if(node.nodeName==='#text')return node.value??'';
  return (node.childNodes??[]).map(nodeText).join(' ');
}
function rawNodeText(node:HtmlNode):string{
  if(node.nodeName==='#text')return node.value??'';
  return (node.childNodes??[]).map(rawNodeText).join('');
}
function rowCells(row:HtmlNode):string[]{
  return (row.childNodes??[]).filter(n=>n.tagName==='th'||n.tagName==='td').map(n=>nodeText(n).replace(/\s+/g,' ').trim());
}
function numericValue(value:string):number|null{
  const normalized=value.replace(/[$,%\s,]/g,'');
  if(!normalized||normalized==='—'||normalized==='-')return null;
  const parsed=Number(normalized);return Number.isFinite(parsed)?parsed:null;
}
function normalizeTitle(value:string):string{
  return value.normalize('NFKC').toLocaleLowerCase('en-US').replace(/&/g,'and').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

export function buildBlsRequestHeaders(contactEmail = process.env.MAXER_BLS_CONTACT_EMAIL): Record<string,string> {
  const email = contactEmail?.trim() ?? '';
  const headers: Record<string, string> = {
    accept: 'text/html,application/xhtml+xml',
    'user-agent': 'Maxer/0.1 (+https://github.com/AllenRogers6/maxer)'
  };
  if (!email) return headers;
  const [local, domain, ...extra] = email.split('@');
  const invalidCharacters = [32, 9, 10, 13, 60, 62];
  if (email.length > 254 || !local || !domain || extra.length > 0 ||
      !domain.includes('.') || domain.startsWith('.') || domain.endsWith('.') ||
      invalidCharacters.some((character) => email.includes(String.fromCharCode(character)))) {
    throw new Error('MAXER_BLS_CONTACT_EMAIL must contain a valid operator contact email when provided.');
  }
  return {
    ...headers,
    from: email,
    'user-agent': 'Maxer/0.1 (+https://github.com/AllenRogers6/maxer; contact: mailto:' + email + ')'
  };
}

function classifyBlsRefreshError(error:unknown):string{
  const message=error instanceof Error?error.message:String(error??'');
  const code=error&&typeof error==='object'&&'code' in error?String((error as {code?:unknown}).code??''):'';
  const status=/BLS returned HTTP (\d{3})/i.exec(message);
  if(/MAXER_BLS_CONTACT_EMAIL/.test(message))return 'BLS_CONTACT_EMAIL_NOT_CONFIGURED';
  if(status?.[1])return 'BLS_HTTP_'+status[1];
  if(/occupational projections did not contain|parseable detailed occupation rows/i.test(message))return 'BLS_PROJECTION_FORMAT';
  if(/fewer than 100 detailed occupations|incomplete occupation ranking/i.test(message))return 'BLS_PROJECTION_INCOMPLETE';
  if(/timed? ?out|abort/i.test(message)||code==='ETIMEDOUT'||code==='ECONNRESET')return 'BLS_NETWORK_TIMEOUT';
  if(code==='ENOTFOUND'||code==='EAI_AGAIN')return 'BLS_DNS_FAILURE';
  if(/non-public or unsupported network address/i.test(message))return 'BLS_NETWORK_POLICY_BLOCK';
  return 'BLS_REFRESH_FAILED';
}
function dateFromBlsFooter(html:string,fallback:string):string{
  const match=/Last\s+Modified\s+Date\s*:?\s*([A-Za-z]+\s+\d{1,2},\s+\d{4})/i.exec(html);
  if(!match?.[1])return fallback;
  const date=new Date(match[1]+' 12:00:00 UTC');
  return Number.isFinite(date.getTime())?date.toISOString().slice(0,10):fallback;
}

function projectedOccupationFromCells(cells:string[]):ProjectedOccupation|null{
  if(cells.length<12||cells[2]?.trim().toLowerCase()!=='line item')return null;
  const title=cells[0]?.trim()??'',soc=cells[1]?.trim()??'';
  const emp25=numericValue(cells[3]??''),emp35=numericValue(cells[4]??''),change=numericValue(cells[7]??''),openings=numericValue(cells[10]??'');
  if(!title||!/^\d{2}-\d{4}$/.test(soc)||emp25===null||emp35===null||change===null||openings===null)return null;
  return {
    title,soc,employmentType:'Line item',employment2025:Math.round(emp25*1000),employment2035:Math.round(emp35*1000),
    employmentChange:Math.round(change*1000),growthPercent:numericValue(cells[8]??''),
    annualOpenings:Math.round(openings*1000),medianAnnualWage:numericValue(cells[11]??''),
    typicalEducation:cells[12]?.trim()||null,relatedWorkExperience:cells[13]?.trim()||null,
    typicalOnTheJobTraining:cells[14]?.trim()||null
  };
}
function projectedOccupationFromDatabaseRow(row:HtmlNode):ProjectedOccupation|null{
  const nodes=(row.childNodes??[]).filter(node=>node.tagName==='th'||node.tagName==='td');
  if(nodes.length<8)return null;
  const cells=nodes.map(node=>nodeText(node).replace(/\s+/g,' ').trim());
  const titleLink=nodes[0]?descendants(nodes[0],node=>node.tagName==='a')[0]:undefined;
  const title=(titleLink?nodeText(titleLink):cells[0]??'').replace(/\s+/g,' ').trim();
  const soc=cells[1]??'';
  const emp25=numericValue(cells[2]??''),emp35=numericValue(cells[3]??'');
  const change=numericValue(cells[4]??''),growth=numericValue(cells[5]??'');
  const openings=numericValue(cells[6]??''),medianWage=numericValue(cells[7]??'');
  if(!title||!/^\d{2}-\d{4}$/.test(soc)||emp25===null||emp35===null||change===null||growth===null||openings===null)return null;
  return {
    title,soc,employmentType:'Line item',employment2025:Math.round(emp25*1000),employment2035:Math.round(emp35*1000),
    employmentChange:Math.round(change*1000),growthPercent:growth,annualOpenings:Math.round(openings*1000),
    medianAnnualWage:medianWage,typicalEducation:cells[8]?.trim()||null,
    relatedWorkExperience:cells[10]?.trim()||null,typicalOnTheJobTraining:cells[12]?.trim()||null
  };
}
export function parseBlsOccupationalProjections(html:string):ProjectedOccupation[]{
  if(!html||Buffer.byteLength(html,'utf8')>MAX_RESPONSE_BYTES)throw new Error('BLS occupational projection data is empty or exceeds the response limit.');
  const document=parse(html) as unknown as HtmlNode;
  const occupations=new Map<string,ProjectedOccupation>();
  for(const table of descendants(document,n=>n.tagName==='table')){
    for(const row of descendants(table,n=>n.tagName==='tr')){
      const cells=rowCells(row);
      const occupation=projectedOccupationFromCells(cells)??projectedOccupationFromDatabaseRow(row);
      if(occupation)occupations.set(occupation.soc,occupation);
    }
  }
  if(!occupations.size){
    const preformatted=descendants(document,n=>n.tagName==='pre');
    for(const block of preformatted){
      for(const line of rawNodeText(block).split(/\r?\n/)){
        if(!line.includes('|'))continue;
        const cells=line.split(/\s*\|\s*/).map(cell=>cell.trim());
        const occupation=projectedOccupationFromCells(cells);
        if(occupation)occupations.set(occupation.soc,occupation);
      }
    }
  }
  if(occupations.size)return [...occupations.values()];
  throw new Error('BLS occupational projections did not contain parseable detailed occupation rows.');
}
export function parseBlsOewsEmployment(html:string,projections:ProjectedOccupation[]):Map<string,{currentEmployment:number;annualMeanWage:number|null}>{
  if(!html||Buffer.byteLength(html,'utf8')>MAX_RESPONSE_BYTES)throw new Error('BLS OEWS employment data is empty or exceeds the response limit.');
  const document=parse(html) as unknown as HtmlNode;
  const expectedTitles=new Map(projections.map(item=>[normalizeTitle(item.title),item]));
  const preformatted=descendants(document,n=>n.tagName==='pre');
  const text=(preformatted.length?preformatted:[document]).map(rawNodeText).join('\n');
  const output=new Map<string,{currentEmployment:number;annualMeanWage:number|null}>();
  for(const line of text.split(/\r?\n/)){
    const match=/^\s*(.+?)(?:\.{2,}\s*|\s{2,})([\d,]+)\s+\$?([\d.]+)\s+\$?([\d,]+)\s+\$?([\d.]+)\s*$/.exec(line);
    if(!match)continue;
    const item=expectedTitles.get(normalizeTitle((match[1]??'').replace(/\.{2,}/g,'').trim()));
    if(!item)continue;
    const employment=numericValue(match[2]??''),meanWage=numericValue(match[4]??'');
    if(employment===null||employment<=0)continue;
    output.set(item.soc,{currentEmployment:Math.round(employment),annualMeanWage:meanWage});
  }
  return output;
}

async function fetchBlsHtml(url:string):Promise<string>{
  const headers=buildBlsRequestHeaders();
  const host=new URL(url).hostname;
  await waitForSourceHttpHost(host);
  const response=await fetchPinnedPublic(url,{headers,signal:AbortSignal.timeout(15000),redirect:'error'});
  recordSourceHttpHostResponse(host,response.status,response.headers.get('retry-after'));
  if(!response.ok)throw new Error('BLS returned HTTP '+response.status+'.');
  if(Number(response.headers.get('content-length')??0)>MAX_RESPONSE_BYTES)throw new Error('BLS response exceeded the 3 MB size limit.');
  const html=await response.text();
  if(Buffer.byteLength(html,'utf8')>MAX_RESPONSE_BYTES)throw new Error('BLS response exceeded the 3 MB size limit.');
  return html;
}
function readCache():CacheRow|null{
  return getDatabase().sqlite.prepare('SELECT snapshot_json, fetched_at, next_refresh_at, refresh_lease_expires_at, last_error FROM labor_market_cache WHERE id = 1').get() as CacheRow|null;
}
export function normalizeBlsLaborMarketSnapshot(snapshot:BlsLaborMarketSnapshot):BlsLaborMarketSnapshot{
  const occupations=Array.isArray(snapshot.occupations)?snapshot.occupations:[];
  const fastestGrowing=Array.isArray(snapshot.fastestGrowing)
    ? snapshot.fastestGrowing
    : occupations.filter(item=>item.growthPercent!==null).toSorted((a,b)=>(b.growthPercent??-Infinity)-(a.growthPercent??-Infinity));
  const largestGains=Array.isArray(snapshot.largestGains)
    ? snapshot.largestGains
    : [...occupations].toSorted((a,b)=>b.employmentChange-a.employmentChange);
  const mostEmployed=Array.isArray(snapshot.mostEmployed)
    ? snapshot.mostEmployed
    : occupations.filter(item=>item.currentEmployment!==null).toSorted((a,b)=>(b.currentEmployment??0)-(a.currentEmployment??0));
  const mostOpenings=Array.isArray(snapshot.mostOpenings)
    ? snapshot.mostOpenings
    : [...occupations].toSorted((a,b)=>b.annualOpenings-a.annualOpenings);
  const underRadar=Array.isArray(snapshot.underRadar)
    ? snapshot.underRadar
    : selectUnderRadarOccupations(occupations,30);
  return {...snapshot,occupations,fastestGrowing,largestGains,mostEmployed,mostOpenings,underRadar};
}
function snapshotFromCache(row:CacheRow|null):NationalLaborMarketSnapshot|null{
  if(!row?.snapshot_json||!row.fetched_at)return null;
  try{
    const stored=JSON.parse(row.snapshot_json) as Omit<BlsLaborMarketSnapshot,'stale'|'lastError'> | Omit<WorldBankLaborMarketSnapshot,'stale'|'lastError'>;
    let normalized={...stored,kind:stored.kind??'bls'} as NationalLaborMarketSnapshot;
    if(normalized.kind==='bls'){
      normalized=normalizeBlsLaborMarketSnapshot(normalized);
    }
    return {...normalized,stale:Boolean(row.last_error)||Date.now()>Date.parse(row.next_refresh_at??normalized.nextRefreshAt),nextRefreshAt:row.next_refresh_at??normalized.nextRefreshAt,lastError:row.last_error} as NationalLaborMarketSnapshot;
  }catch{return null;}
}
function refreshHours():number{
  const configured=getSearchPreferences().marketDataRefreshHours??24;
  return ALLOWED_REFRESH_HOURS.has(configured)?configured:24;
}
function claimRefreshSlot(forceSchedule:boolean,ignoreRetry=false):boolean{
  const client=getDatabase().sqlite,nowMs=Date.now(),lease=new Date(nowMs+REFRESH_LEASE_MS).toISOString();
  return client.transaction(()=>{
    const row=readCache(),leaseUntil=row?.refresh_lease_expires_at?Date.parse(row.refresh_lease_expires_at):0;
    if(leaseUntil>nowMs)return false;
    const retryAt=row?.last_error&&row.next_refresh_at?Date.parse(row.next_refresh_at):0;
    const scheduledAt=row?.next_refresh_at?Date.parse(row.next_refresh_at):0;
    if(!ignoreRetry&&row?.last_error&&retryAt>nowMs)return false;
    if(!forceSchedule&&row?.snapshot_json&&nowMs<scheduledAt)return false;
    client.prepare('INSERT INTO labor_market_cache (id,next_refresh_at,refresh_lease_expires_at) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET refresh_lease_expires_at=excluded.refresh_lease_expires_at').run(lease,lease);
    return true;
  }).immediate();
}
export function buildBlsLaborMarketSnapshot(
  projections:ProjectedOccupation[],
  employment:Map<string,{currentEmployment:number;annualMeanWage:number|null}>,
  intervalHours:number,
  fetchedAtMs=Date.now(),
  oewsPublishedAt='2026-05-15',
  projectionsPublishedAt='2026-08-27'
):BlsLaborMarketSnapshot {
  const occupations:MarketOccupation[]=projections.map(item=>{
    const current=employment.get(item.soc);
    return {...item,currentEmployment:current?.currentEmployment??null,annualMeanWage:current?.annualMeanWage??null};
  });
  const fetchedAt=new Date(fetchedAtMs).toISOString(),nextRefreshAt=new Date(fetchedAtMs+intervalHours*60*60*1000).toISOString();
  const fastestGrowing=occupations.filter(item=>item.growthPercent!==null).toSorted((a,b)=>(b.growthPercent??-Infinity)-(a.growthPercent??-Infinity));
  const largestGains=[...occupations].toSorted((a,b)=>b.employmentChange-a.employmentChange);
  const mostEmployed=occupations.filter(item=>item.currentEmployment!==null).toSorted((a,b)=>(b.currentEmployment??0)-(a.currentEmployment??0));
  const mostOpenings=[...occupations].toSorted((a,b)=>b.annualOpenings-a.annualOpenings);
  const underRadar=selectUnderRadarOccupations(occupations,30);
  return {
    kind:'bls',
    occupations,fastestGrowing,largestGains,mostEmployed,mostOpenings,underRadar,
    projectionsSourceUrl:BLS_OCCUPATIONAL_PROJECTIONS_URL,oewsSourceUrl:BLS_OEWS_NATIONAL_URL,
    projectionsPublishedAt,
    oewsPublishedAt,
    employmentReferencePeriod:'May 2025',fetchedAt,nextRefreshAt,refreshHours:intervalHours,stale:false,lastError:null
  };
}
async function fetchNationalSnapshot(intervalHours:number):Promise<BlsLaborMarketSnapshot>{
  const projectionHtml=await fetchBlsHtml(BLS_OCCUPATIONAL_PROJECTIONS_URL);
  const projections=parseBlsOccupationalProjections(projectionHtml);
  if(projections.length<100)throw new Error('BLS occupational projections returned fewer than 100 detailed occupations.');

  let employment=new Map<string,{currentEmployment:number;annualMeanWage:number|null}>();
  let oewsPublishedAt='2026-05-15';
  try{
    const oewsHtml=await fetchBlsHtml(BLS_OEWS_NATIONAL_URL);
    const parsedEmployment=parseBlsOewsEmployment(oewsHtml,projections);
    if(parsedEmployment.size<100)throw new Error('BLS OEWS enrichment returned fewer than 100 matched occupations.');
    employment=parsedEmployment;
    oewsPublishedAt=dateFromBlsFooter(oewsHtml,'2026-05-15');
  }catch(error){
    const failureCode=classifyBlsRefreshError(error);
    recordDiagnostic({
      scope:'worker',
      event:'worker.labor_market.oews_enrichment_unavailable',
      level:'warn',
      message:'Optional BLS OEWS enrichment unavailable ('+failureCode+').',
      details:{failureCode}
    });
  }
  return buildBlsLaborMarketSnapshot(
    projections,employment,intervalHours,Date.now(),oewsPublishedAt,
    dateFromBlsFooter(projectionHtml,'2026-08-27')
  );
}
function snapshotMatchesSelection(snapshot:NationalLaborMarketSnapshot|null):boolean {
  if(!snapshot)return false;
  const preferences=getSearchPreferences();
  if(preferences.marketDataProvider==='world-bank'){
    const expectedCode=preferences.marketDataScope==='world'?'WLD':preferences.marketDataCountryCode??'USA';
    return snapshot.kind==='world-bank'&&snapshot.countryCode===expectedCode;
  }
  return snapshot.kind==='bls';
}
export async function refreshNationalLaborMarketData(force=false):Promise<NationalLaborMarketSnapshot|null>{
  if(inFlight){await inFlight;const latest=snapshotFromCache(readCache());return snapshotMatchesSelection(latest)?latest:null;}
  const preferences=getSearchPreferences();
  const intervalHours=refreshHours();
  const current=snapshotFromCache(readCache());
  const selectionMatches=snapshotMatchesSelection(current);
  const cacheHasSnapshot=Boolean(readCache()?.snapshot_json);
  const cacheRow=readCache();
  const retryInitialFailure=!initialRefreshAttempted&&(!cacheHasSnapshot||Boolean(cacheRow?.last_error));
  const forceSchedule=force||retryInitialFailure||(cacheHasSnapshot&&!selectionMatches);
  if(!claimRefreshSlot(forceSchedule,force||retryInitialFailure))return selectionMatches?current:null;
  initialRefreshAttempted=true;
  inFlight=(async()=>{
    try{
      const snapshot=preferences.marketDataProvider==='world-bank'
        ? await fetchWorldBankLaborMarketSnapshot(preferences.marketDataScope??'world',preferences.marketDataCountryCode??'USA',intervalHours)
        : await fetchNationalSnapshot(intervalHours);
      const cached={...snapshot,stale:false,lastError:null};
      getDatabase().sqlite.prepare('UPDATE labor_market_cache SET snapshot_json=?,fetched_at=?,next_refresh_at=?,refresh_lease_expires_at=NULL,last_error=NULL WHERE id=1').run(JSON.stringify(cached),snapshot.fetchedAt,snapshot.nextRefreshAt);
    }catch(error){
      const message=error instanceof Error?error.message.slice(0,500):'Labor-market data refresh failed.';
      const failureCode=classifyBlsRefreshError(error);
      recordDiagnostic({
        scope:'worker',
        event:'worker.labor_market_refresh.failed',
        level:'error',
        message:'BLS labor-market refresh failed ('+failureCode+').',
        details:{failureCode}
      });
      const retryAt=new Date(Date.now()+FAILURE_RETRY_MS).toISOString();
      getDatabase().sqlite.prepare('UPDATE labor_market_cache SET next_refresh_at=?,refresh_lease_expires_at=NULL,last_error=? WHERE id=1').run(retryAt,message);
    }
  })();
  await inFlight;inFlight=null;
  const updated=snapshotFromCache(readCache());
  return snapshotMatchesSelection(updated)?updated:null;
}
export function getCachedBlsLaborMarketSnapshot(): BlsLaborMarketSnapshot | null {
  const snapshot = snapshotFromCache(readCache());
  return snapshot?.kind === 'bls' && snapshotMatchesSelection(snapshot) ? snapshot : null;
}

export async function getNationalLaborMarketData():Promise<NationalLaborMarketSnapshot|null>{
  const current=snapshotFromCache(readCache());
  const refreshed=await refreshNationalLaborMarketData();
  const selected=refreshed??current;
  return snapshotMatchesSelection(selected)?selected:null;
}
