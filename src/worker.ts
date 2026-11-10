import { randomUUID } from 'node:crypto';
import { sqlite } from './lib/server/db';
import { runSearch } from './lib/server/jobs/service';

let stopping=false;
process.on('SIGINT',()=>{stopping=true;});
process.on('SIGTERM',()=>{stopping=true;});
const sleep=(ms:number)=>new Promise((resolve)=>setTimeout(resolve,ms));
const workerId=randomUUID();

async function processDueSearch():Promise<boolean>{
  const now=Date.now();
  const due=sqlite.prepare(`SELECT * FROM scheduled_searches WHERE enabled=1 AND next_run_at<=?
    AND (lease_expires_at IS NULL OR lease_expires_at<?) ORDER BY next_run_at LIMIT 1`).get(now,now) as
    {id:string;user_id:number;interval_minutes:number}|undefined;
  if(!due) return false;
  const claim=sqlite.prepare(`UPDATE scheduled_searches SET lease_expires_at=?,updated_at=?
    WHERE id=? AND enabled=1 AND (lease_expires_at IS NULL OR lease_expires_at<?)`)
    .run(now+5*60_000,now,due.id,now);
  if(claim.changes!==1) return false;
  try{await runSearch(due.user_id);}
  finally{
    const finished=Date.now();
    sqlite.prepare('UPDATE scheduled_searches SET last_run_at=?,next_run_at=?,lease_expires_at=NULL,updated_at=? WHERE id=?')
      .run(finished,finished+due.interval_minutes*60_000,finished,due.id);
  }
  return true;
}
process.stdout.write('Maxer worker '+workerId+' started.\n');
while(!stopping){
  try{const processed=await processDueSearch();if(!processed) await sleep(15_000);}
  catch(error){process.stderr.write('Worker cycle failed: '+(error instanceof Error?error.message:'unknown error')+'\n');await sleep(15_000);}
}
process.stdout.write('Maxer worker stopped.\n');
