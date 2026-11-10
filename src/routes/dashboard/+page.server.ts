import { sqlite } from '$lib/server/db';
import type { PageServerLoad } from './$types';

interface SearchRunRow {
  status:string;started_at:number;completed_at:number|null;results_count:number;error_summary:string|null;
}
export const load:PageServerLoad=()=>{
  const count=(sql:string)=>(sqlite.prepare(sql).get() as {count:number}).count;
  const jobs=count('SELECT COUNT(*) AS count FROM jobs');
  const saved=count("SELECT COUNT(*) AS count FROM dispositions WHERE user_id=1 AND state='saved'");
  const applications=count('SELECT COUNT(*) AS count FROM applications WHERE user_id=1');
  const active=count("SELECT COUNT(*) AS count FROM applications WHERE user_id=1 AND status NOT IN ('rejected','withdrawn','closed')");
  const sources=count("SELECT COUNT(*) AS count FROM sources WHERE user_id=1 AND enabled=1 AND type IN ('greenhouse','lever')");
  const lastRun=sqlite.prepare('SELECT status,started_at,completed_at,results_count,error_summary FROM search_runs WHERE user_id=1 ORDER BY started_at DESC LIMIT 1').get() as SearchRunRow|undefined;
  return {stats:{jobs,saved,applications,active,sources},lastRun};
};
