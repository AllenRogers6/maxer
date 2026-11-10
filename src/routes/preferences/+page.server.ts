import { fail } from '@sveltejs/kit';
import { sqlite } from '$lib/server/db';
import { recalculateMatches } from '$lib/server/jobs/service';
import type { Actions,PageServerLoad } from './$types';

const employmentTypes=['fulltime','parttime','contract'];
const arrangements=['onsite','hybrid','remote'];
export const load:PageServerLoad=()=>{
  const row=sqlite.prepare('SELECT * FROM preferences WHERE user_id=1').get() as
    {location_text:string;radius_miles:number;employment_types_json:string;work_arrangements_json:string;
     include_temporary:number;include_contract:number;minimum_pay_cents:number|null;auto_search:number;search_interval_minutes:number}|undefined;
  if(!row) throw new Error('Preferences are unavailable.');
  const parse=(value:string)=>{
    try{const result:unknown=JSON.parse(value);return Array.isArray(result)?result.filter((item):item is string=>typeof item==='string'):[];}
    catch{return [];}
  };
  return {preferences:{...row,employmentTypes:parse(row.employment_types_json),workArrangements:parse(row.work_arrangements_json)}};
};
export const actions:Actions={
  save:async({request})=>{
    const form=await request.formData(),location=String(form.get('location')??'').trim();
    const radius=Number(form.get('radius')),pay=String(form.get('minimumPay')??'').trim(),interval=Number(form.get('interval'));
    const selectedTypes=form.getAll('employmentTypes').map(String).filter((value)=>employmentTypes.includes(value));
    const selectedArrangements=form.getAll('workArrangements').map(String).filter((value)=>arrangements.includes(value));
    if(!location||location.length>160) return fail(400,{error:'Enter a search location up to 160 characters.'});
    if(!Number.isInteger(radius)||radius<1||radius>150) return fail(400,{error:'Radius must be between 1 and 150 miles.'});
    if(!Number.isInteger(interval)||interval<60||interval>10080) return fail(400,{error:'Search interval must be between 60 minutes and 7 days.'});
    if(!selectedTypes.length||!selectedArrangements.length) return fail(400,{error:'Select at least one employment type and one work arrangement.'});
    let minimumPayCents:number|null=null;
    if(pay){const value=Number(pay);if(!Number.isFinite(value)||value<0||value>1000000) return fail(400,{error:'Enter a valid minimum pay amount.'});minimumPayCents=Math.round(value*100);}
    const now=Date.now(),includeRemote=selectedArrangements.includes('remote')?1:0;
    const includeTemporary=form.get('includeTemporary')==='on'?1:0,includeContract=form.get('includeContract')==='on'?1:0;
    const autoSearch=form.get('autoSearch')==='on'?1:0;
    sqlite.transaction(()=>{
      sqlite.prepare(`UPDATE preferences SET location_text=?,radius_miles=?,employment_types_json=?,work_arrangements_json=?,
        include_remote=?,include_temporary=?,include_contract=?,minimum_pay_cents=?,auto_search=?,search_interval_minutes=?,updated_at=?
        WHERE user_id=1`).run(location,radius,JSON.stringify(selectedTypes),JSON.stringify(selectedArrangements),
          includeRemote,includeTemporary,includeContract,minimumPayCents,autoSearch,interval,now);
      sqlite.prepare('UPDATE scheduled_searches SET enabled=?,interval_minutes=?,next_run_at=?,lease_expires_at=NULL,updated_at=? WHERE user_id=1')
        .run(autoSearch,interval,now+interval*60_000,now);
    })();
    recalculateMatches(1);
    return {saved:true};
  }
};
