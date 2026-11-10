import { hasPayDisclosure } from '../../shared/pay';
import type { JobPreferences,MatchResult,SourceJob } from './types';

const TEMPORARY_TERMS=/\b(temporary|temp agency|staffing agency|seasonal|short[- ]term)\b/i;
const CONTRACT_TERMS=/\b(contractor|contract position|independent contractor|1099|freelance)\b/i;
const ENTRY_TERMS=/\b(entry[- ]level|no experience|no prior experience|training provided|will train|junior|trainee|beginner)\b/i;
const DEGREE_TERMS=/\b(bachelor'?s degree|four[- ]year degree|master'?s degree|phd)\b/i;

export function scoreJob(job:SourceJob,preferences:JobPreferences):MatchResult {
  const text=job.title+' '+(job.description??'');
  const excluded=
    (TEMPORARY_TERMS.test(text)&&!preferences.includeTemporary)?'May be temporary, seasonal, or staffing-agency work.':
    (CONTRACT_TERMS.test(text)&&!preferences.includeContract)?'May be a contract or independent-contractor role.':
    (job.workArrangement&&!preferences.workArrangements.includes(job.workArrangement))?'Work arrangement does not match your selected preferences.':
    (job.employmentType&&!preferences.employmentTypes.includes(job.employmentType))?'Employment type does not match your selected preferences.':null;
  const entry=ENTRY_TERMS.test(text)?20:8;
  const directHire=TEMPORARY_TERMS.test(text)||CONTRACT_TERMS.test(text)?0:12;
  const locationToken=preferences.locationText.toLowerCase().split(',')[0]?.trim()??'';
  const cityTokens=locationToken.replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter((token)=>token.length>2);
  const location=job.location?(cityTokens.some((token)=>job.location?.toLowerCase().includes(token))?15:7):6;
  const qualification=DEGREE_TERMS.test(text)?2:15;
  const employment=job.employmentType?(preferences.employmentTypes.includes(job.employmentType)?10:0):5;
  const pay=hasPayDisclosure(text)?10:5;
  const fresh=job.postedAt?(Date.now()-job.postedAt<=30*86_400_000?10:3):5;
  const breakdown={entryLevelFit:entry,ongoingDirectHireConfidence:directHire,locationFit:location,qualificationFit:qualification,employmentTypeFit:employment,payTransparency:pay,freshness:fresh};
  const reasons:string[]=[];const concerns:string[]=[];
  if(ENTRY_TERMS.test(text)) reasons.push('Mentions entry-level work, training, or limited experience requirements.');
  if(!DEGREE_TERMS.test(text)) reasons.push('No four-year degree requirement was identified in the available text.');
  if(job.employmentType&&preferences.employmentTypes.includes(job.employmentType)) reasons.push('Employment type matches your preferences.');
  if(job.location) reasons.push('Location is listed as '+job.location+'.'); else concerns.push('Work location was not provided by the source.');
  if(!job.employmentType) concerns.push('Employment type was not confirmed by the source.');
  if(!job.postedAt) concerns.push('The source did not provide a posting date.');
  if(!hasPayDisclosure(text)) concerns.push('Pay was not disclosed in the available listing text.');
  if(preferences.minimumPayCents!==null) concerns.push('Your minimum pay target cannot be verified because this source does not provide structured compensation data.');
  if(DEGREE_TERMS.test(text)) concerns.push('A degree requirement may conflict with your preferences.');
  if(directHire<20) concerns.push('Direct-hire status was not independently verified; confirm the employer and hiring relationship.');
  const score=Math.max(0,Math.min(100,Math.round(Object.values(breakdown).reduce((sum,value)=>sum+value,0))));
  return {score,breakdown,reasons,concerns,excluded};
}
export function canonicalJobKey(job:SourceJob):string {
  const normalize=(value:string)=>value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,90);
  const parts=[normalize(job.company),normalize(job.title),normalize(job.location??'')].filter(Boolean);
  if(!job.location) parts.push('location-unknown',normalize(job.externalId));
  return parts.join(':');
}
