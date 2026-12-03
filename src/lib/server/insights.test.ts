import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { classifyStoredJobs, createCategory, getJobCategoryIds, listCategories, setUserJobCategories } from './categories.js';
import { applyPluginsToStoredJobs, createUserPlugin, evaluateJobPlugins, updateUserPlugin } from './plugins.js';
import { getAnalyticsSnapshot, trackAnalyticsEvent } from './analytics.js';
import { getSearchPreferences, updateSearchPreferences } from './jobs.js';
import { getFastestGrowingOccupations, getLargestProjectedGains } from './occupational-projections.js';

const originalDirectory=process.env.MAXER_DATA_DIR;
let directory:string|undefined;
let jobId='';
let secondJobId='';
let thirdJobId='';
let timestamp='';

beforeAll(()=>{
  directory=mkdtempSync(join(tmpdir(),'maxer-insights-'));
  process.env.MAXER_DATA_DIR=directory;
  const client=getDatabase().sqlite;
  timestamp=new Date().toISOString();
  client.prepare('INSERT INTO preferences(id,created_at,updated_at) VALUES(1,?,?)').run(timestamp,timestamp);
  jobId=randomUUID();
  secondJobId=randomUUID();
  thirdJobId=randomUUID();
  const insertJob=client.prepare(`INSERT INTO job_postings(id,canonical_key,title,employer_name,location_text,description_text,status,first_seen_at,last_seen_at)
    VALUES(?,?,?,?,?,?,'active',?,?)`);
  insertJob.run(jobId,randomUUID(),'Junior IT Support Analyst','Example Systems','Minneapolis, MN','Provide IT support, troubleshoot Linux desktops, write SQL queries, and maintain Excel reports.',timestamp,timestamp);
  insertJob.run(secondJobId,randomUUID(),'IT Support Associate','Example Systems','Minneapolis, MN','Deliver technical customer support, manage Linux devices, use SQL databases and Excel spreadsheets.',timestamp,timestamp);
  insertJob.run(thirdJobId,randomUUID(),'Warehouse Coordinator','Another Example Systems','Minneapolis, MN',null,timestamp,timestamp);
  const insertMatch=client.prepare('INSERT INTO job_matches(id,job_posting_id,score,breakdown_json,reasons_json,scoring_version,evaluated_at) VALUES(?,?,?,?,?,?,?)');
  insertMatch.run(randomUUID(),jobId,86,'{}','[]',1,timestamp);
  insertMatch.run(randomUUID(),secondJobId,78,'{}','[]',1,timestamp);
});

afterAll(()=>{
  try{getDatabase().sqlite.close()}catch{}
  if(originalDirectory===undefined)delete process.env.MAXER_DATA_DIR;else process.env.MAXER_DATA_DIR=originalDirectory;
  if(directory)rmSync(directory,{recursive:true,force:true});
});

describe('job categories',()=>{
  it('classifies stored postings and preserves automatic labels when users add custom categories',()=>{
    classifyStoredJobs();
    const all=listCategories();
    const support=all.find(item=>item.slug==='it-support');
    expect(support?.jobCount).toBeGreaterThan(0);
    const custom=createCategory({name:'Entry-level IT',color:'#123ABC'});
    expect(setUserJobCategories(jobId,[custom.id])).toBe(true);
    expect(getJobCategoryIds(jobId)).toContain(custom.id);
    expect(getJobCategoryIds(jobId,true)).toEqual([custom.id]);
    expect(getJobCategoryIds(jobId)).toContain(support?.id);
  });

  it('rejects manual assignment of built-in categories',()=>{
    const builtin=listCategories().find(item=>item.isBuiltin);
    expect(()=>setUserJobCategories(jobId,[builtin!.id])).toThrow('Only custom categories');
  });
});

describe('constrained user plugins',()=>{
  it('applies matching rules and removes plugin-owned categories when disabled',()=>{
    const plugin=createUserPlugin({
      name:'IT roles',
      version:'1.0.0',
      description:'Highlights junior IT support roles.',
      rules:{matchTerms:['junior','it support'],excludeTerms:['senior'],scoreAdjustment:8,badge:'Entry-level',categorySlugs:['cybersecurity']}
    });
    const manifest={name:'IT roles',version:'1.0.0',description:'Highlights junior IT support roles.',rules:{matchTerms:['junior','it support'],excludeTerms:['senior'],scoreAdjustment:8,badge:'Entry-level',categorySlugs:['cybersecurity']}};
    expect(updateUserPlugin(plugin.id,{...manifest,enabled:true})).toBe(true);
    expect(evaluateJobPlugins({id:jobId,title:'Junior IT Support Analyst',employerName:'Example Systems'})).toMatchObject({
      scoreAdjustment:8,badges:['Entry-level'],matchedPlugins:['IT roles']
    });
    expect(getJobCategoryIds(jobId).some(id=>listCategories().find(item=>item.id===id)?.slug==='cybersecurity')).toBe(true);
    expect(updateUserPlugin(plugin.id,{...manifest,enabled:false})).toBe(true);
    applyPluginsToStoredJobs();
    const assignments=getDatabase().sqlite.prepare("SELECT COUNT(*) AS count FROM job_category_assignments WHERE job_posting_id=? AND source='plugin'").get(jobId) as {count:number};
    expect(assignments.count).toBe(0);
  });
});

describe('personal job-search analytics',()=>{
  it('reports jobs, searches, viewed roles, and applications submitted in the last 30 days',()=>{
    const pulseCategory=createCategory({name:'Technical Support Pulse',color:'#0D9488'});
    setUserJobCategories(jobId,[pulseCategory.id]);
    setUserJobCategories(secondJobId,[pulseCategory.id]);
    trackAnalyticsEvent('job_view',jobId,{origin:'test'});
    trackAnalyticsEvent('job_saved',jobId,{origin:'test'});
    trackAnalyticsEvent('job_apply_opened',jobId,{origin:'test'});
    const client=getDatabase().sqlite;
    client.prepare('INSERT INTO search_activity(id,search_query,location_label,filters_json,result_count,created_at) VALUES(?,?,?,?,?,?)')
      .run(randomUUID(),'junior IT support','Minneapolis, MN','{}',1,timestamp);
    const applicationId=randomUUID();
    client.prepare('INSERT INTO applications(id,job_posting_id,status,applied_at,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run(applicationId,jobId,'interview_scheduled',timestamp,timestamp,timestamp);
    const closedSavedApplicationId=randomUUID();
    client.prepare('INSERT INTO applications(id,job_posting_id,status,applied_at,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run(closedSavedApplicationId,secondJobId,'closed',null,timestamp,timestamp);
    client.prepare('INSERT INTO application_status_events(id,application_id,from_status,to_status,occurred_at) VALUES(?,?,?,?,?)')
      .run(randomUUID(),closedSavedApplicationId,'saved','closed',timestamp);
    const neverSubmittedWithdrawnId=randomUUID();
    client.prepare('INSERT INTO applications(id,job_posting_id,status,applied_at,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run(neverSubmittedWithdrawnId,thirdJobId,'withdrawn',null,timestamp,timestamp);
    client.prepare('INSERT INTO application_status_events(id,application_id,from_status,to_status,occurred_at) VALUES(?,?,?,?,?)')
      .run(randomUUID(),neverSubmittedWithdrawnId,'saved','withdrawn',timestamp);
    client.prepare('INSERT INTO application_status_events(id,application_id,from_status,to_status,occurred_at) VALUES(?,?,?,?,?)')
      .run(randomUUID(),applicationId,'applied','interview_scheduled',timestamp);
    client.prepare(`
      INSERT INTO recommendation_events(id,job_posting_id,event_type,section,position,recommendation_score,feedback_reason,created_at)
      VALUES(?,?,?, ?,1,80,?,?)
    `).run(randomUUID(),jobId,'impression','top-picks',null,timestamp);
    client.prepare(`
      INSERT INTO recommendation_events(id,job_posting_id,event_type,section,position,recommendation_score,feedback_reason,created_at)
      VALUES(?,?,?, ?,1,80,?,?)
    `).run(randomUUID(),jobId,'click','top-picks',null,timestamp);
    client.prepare(`
      INSERT INTO recommendation_events(id,job_posting_id,event_type,section,position,recommendation_score,feedback_reason,created_at)
      VALUES(?,?,?, ?,NULL,NULL,?,?)
    `).run(randomUUID(),jobId,'feedback','top-picks','too_far',timestamp);
    const report=getAnalyticsSnapshot();
    expect(report.recommendationEngagement).toMatchObject({
      impressions30:1,clicks30:1,feedback30:1,clickThroughRate:1
    });
    expect(report.recommendationEngagement.sections[0]).toMatchObject({
      section:'top-picks',impressions:1,clicks:1,feedback:1
    });
    expect(report.metrics.totalJobs).toBe(3);
    expect(report.metrics.totalSearches).toBe(1);
    expect(report.metrics.views30).toBe(1);
    expect(report.metrics.applyOpens30).toBe(1);
    expect(report.metrics.saved30).toBe(1);
    expect(report.metrics.applicationsCreated30).toBe(3);
    expect(report.metrics.applied30).toBe(1);
    expect(report.applicationOutcomes).toMatchObject({
      submitted: 1,
      responses: 1,
      interviews: 1,
      offers: 0,
      rejections: 0,
      withdrawals: 0,
      responseRate: 1,
      interviewRate: 1,
      offerRate: 0,
      medianDaysToResponse: 0,
      medianDaysToInterview: 0
    });
    expect(report.topSearches[0]).toMatchObject({label:'junior IT support',count:1});
    expect(report.topSearchCategories).toContainEqual({label:'IT & Technical Support',count:1});
    expect(report.nicheJobs).toEqual(expect.arrayContaining([
      expect.objectContaining({id:jobId,score:86,discoveryScore:expect.any(Number),ageDays:0,signals:expect.arrayContaining(['Rare title','Strong match'])})
    ]));
    expect(report.newEmployers).toEqual(expect.arrayContaining([
      expect.objectContaining({employerName:'Example Systems',postingCount:2,roleCount:2})
    ]));
    expect(report.skillSignals).toEqual(expect.arrayContaining([
      expect.objectContaining({label:'SQL & databases',jobsMentioning:2,trend:'new'})
    ]));
    expect(report.risingCategories.length).toBeGreaterThan(0);
    expect(report).not.toHaveProperty('popularJobs');
  });
});

describe('national occupational outlook',()=>{
  it('persists the selected country or global labor-market dataset',()=>{
    const preferences=getSearchPreferences();
    const client=getDatabase().sqlite;
    const retryAt=new Date(Date.now()+60*60*1000).toISOString();
    client.prepare('INSERT INTO labor_market_cache(id,next_refresh_at,last_error) VALUES(1,?,?)')
      .run(retryAt,'Previous source failed.');
    updateSearchPreferences({...preferences,marketDataProvider:'world-bank',marketDataScope:'country',marketDataCountryCode:'CAN'});
    expect(getSearchPreferences()).toMatchObject({
      marketDataProvider:'world-bank',marketDataScope:'country',marketDataCountryCode:'CAN'
    });
    expect(client.prepare('SELECT last_error,next_refresh_at FROM labor_market_cache WHERE id=1').get())
      .toMatchObject({last_error:null});
    expect(Date.parse((client.prepare('SELECT next_refresh_at FROM labor_market_cache WHERE id=1').get() as {next_refresh_at:string}).next_refresh_at))
      .toBeLessThanOrEqual(Date.now()+1000);
    updateSearchPreferences({...getSearchPreferences(),marketDataProvider:'bls'});
    expect(getSearchPreferences().marketDataProvider).toBe('bls');
  });

  it('exposes the current BLS high-growth and largest-job-gains rankings',()=>{
    expect(getFastestGrowingOccupations(1)[0]).toMatchObject({title:'Nurse practitioners',growthPercent:41.0});
    expect(getLargestProjectedGains(1)[0]).toMatchObject({title:'Home health and personal care aides',employmentChangeThousands:847.3});
  });
});
