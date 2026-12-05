import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { resolve } from 'node:path';

const root=process.cwd();
const node=process.execPath;
const env={...process.env};
delete process.env.MAXER_DATABASE_KEY;
const children=new Set();
let stopping=false;
let workerRestarts=0;
let workerRestartTimer;

function startChild(args,label){
  const child=spawn(node,args,{cwd:root,env,stdio:'inherit',windowsHide:true});
  children.add(child);
  child.once('exit',(code,signal)=>{
    children.delete(child);
    if(label==='server'&&!stopping){
      process.stderr.write('Maxer server stopped unexpectedly.\n');
      void shutdown(code??1);
    }
    if(label==='worker'&&!stopping){
      workerRestarts++;
      const waitMs=Math.min(1000*2**Math.min(workerRestarts-1,5),30000);
      process.stderr.write('Maxer scheduler stopped. Restarting in '+Math.ceil(waitMs/1000)+' seconds.\n');
      workerRestartTimer=setTimeout(()=>{
        if(!stopping)startChild([resolve(root,'worker.mjs')],'worker');
      },waitMs);
    }
  });
  child.once('error',error=>{
    process.stderr.write('Unable to start Maxer '+label+': '+error.message+'\n');
    if(label==='server')void shutdown(1);
  });
  return child;
}

async function shutdown(exitCode=0){
  if(stopping)return;
  stopping=true;
  if(workerRestartTimer)clearTimeout(workerRestartTimer);
  for(const child of children)if(child.exitCode===null)child.kill('SIGTERM');
  const pending=[...children].filter(child=>child.exitCode===null);
  if(pending.length){
    await Promise.race([
      Promise.all(pending.map(child=>new Promise(resolveExit=>child.once('exit',resolveExit)))),
      delay(5000)
    ]);
  }
  for(const child of children)if(child.exitCode===null)child.kill('SIGKILL');
  process.exitCode=exitCode;
}

process.once('SIGINT',()=>void shutdown(0));
process.once('SIGTERM',()=>void shutdown(0));
process.once('SIGHUP',()=>void shutdown(0));

async function waitForServerReady() {
  const port = Number(process.env.PORT ?? 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid Maxer server port.');
  const url = 'http://127.0.0.1:' + port + '/api/auth/status';
  const deadline = Date.now() + 60_000;

  async function poll() {
    if (stopping) return;
    if (Date.now() >= deadline) {
      throw new Error('Maxer database did not become ready before the startup deadline.');
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (response.ok) return;
    } catch { /* The HTTP server is still starting. */ }
    await delay(150);
    return poll();
  }

  await poll();
}

async function startWorkerAfterServerReady() {
  try {
    await waitForServerReady();
    if (stopping) return;
    process.stderr.write('Maxer database is ready. Starting the background worker after the UI.\n');
    await delay(2500);
    if (!stopping) startChild([resolve(root,'worker.mjs')],'worker');
  } catch (error) {
    process.stderr.write('Maxer worker startup gate failed: ' + (error instanceof Error ? error.message : String(error)) + '\n');
    void shutdown(1);
  }
}

startChild([resolve(root,'scripts/start.mjs')],'server');
void startWorkerAfterServerReady();
