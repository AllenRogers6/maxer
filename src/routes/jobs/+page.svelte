<script lang="ts">
  import type { PageProps } from './$types';
  import { hasPayDisclosure } from '$lib/shared/pay';
  let {data,form}:PageProps=$props();
  const safeArray=(value:string)=>{try{const parsed=JSON.parse(value);return Array.isArray(parsed)?parsed as string[]:[];}catch{return [];}};
</script>
<div class="mb-7 flex flex-wrap items-end justify-between gap-4">
  <div><p class="mb-2 text-sm font-bold uppercase tracking-[.16em] text-[#0f766e]">Discovery</p><h1 class="text-3xl font-bold tracking-tight">{data.savedOnly?'Saved jobs':'Job matches'}</h1><p class="mt-2 text-[#637673]">Ranked using your preferences. Match scores are heuristic estimates, not hiring probabilities.</p></div>
  <div class="flex gap-2"><a class="secondary" href="/jobs">All matches</a><a class="secondary" href="/jobs?state=saved">Saved</a><a class="primary" href="/sources">Run search</a></div>
</div>
{#if form&&'error' in form}<p class="mb-4 text-sm text-red-700" role="alert">{form.error}</p>{/if}
{#if form&&'tracked' in form}<p class="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Application added to your tracker.</p>{/if}
{#if form&&'added' in form}<p class="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Manual job record saved. Review its details and current status at the employer's posting.</p>{/if}
{#if form&&'excluded' in form}<p class="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Job saved, but excluded from ranked matches: {form.excluded}</p>{/if}
<details class="card mb-5 p-5">
  <summary class="cursor-pointer font-bold">Add a job manually</summary>
  <form method="POST" action="?/manual" class="mt-4 grid gap-4 md:grid-cols-2">
    <div class="field"><label for="manual-title">Job title</label><input class="control" id="manual-title" name="title" maxlength="300" required /></div>
    <div class="field"><label for="manual-company">Employer</label><input class="control" id="manual-company" name="company" maxlength="200" required /></div>
    <div class="field"><label for="manual-location">Location</label><input class="control" id="manual-location" name="location" maxlength="500" placeholder="City, state" /></div>
    <div class="field"><label for="manual-url">Job posting URL (HTTPS)</label><input class="control" id="manual-url" name="url" type="url" placeholder="https://..." required /></div>
    <div class="field"><label for="manual-type">Employment type</label><select class="control" id="manual-type" name="employmentType"><option value="">Unknown</option><option value="fulltime">Full-time</option><option value="parttime">Part-time</option><option value="contract">Contract</option></select></div>
    <div class="field"><label for="manual-arrangement">Work arrangement</label><select class="control" id="manual-arrangement" name="workArrangement"><option value="">Unknown</option><option value="onsite">On-site</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option></select></div>
    <div class="field md:col-span-2"><label for="manual-description">Description or notes</label><textarea class="control min-h-24" id="manual-description" name="description" maxlength="20000"></textarea></div>
    <div class="md:col-span-2 flex justify-end"><button class="primary" type="submit">Save job</button></div>
  </form>
  <p class="mt-3 text-xs leading-5 text-[#637673]">Maxer stores the HTTPS link but does not fetch arbitrary URLs. Manual entries are not evidence that the role is still open.</p>
</details>
{#if data.jobs.length}
  <div class="grid gap-4">{#each data.jobs as job}
    <article class="card p-5">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2"><h2 class="text-xl font-bold">{job.title}</h2><span class="tag">{job.score}/100 match</span></div>
          <p class="mt-1 font-semibold text-[#435653]">{job.company}</p>
          <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[#637673]"><span>{job.location??'Location not provided'}</span><span>{job.employment_type??'Employment type unknown'}</span><span>{job.work_arrangement??'Work arrangement unknown'}</span></div>
          <p class="mt-2 text-sm font-semibold">{hasPayDisclosure(job.description)?'Pay details appear in posting; verify amount and pay period.':'Pay not disclosed'}</p>
          <p class="mt-1 text-xs text-[#637673]">Source: {job.source_names??'Source record unavailable'} · {job.job_status==='active'&&job.last_verified_at?'Last checked '+new Date(job.last_verified_at).toLocaleString():'Current status not verified'}</p>
        </div>
        <div class="flex gap-2">{#if job.apply_url}<a class="secondary" href={job.apply_url} target="_blank" rel="noopener noreferrer">View posting</a>{/if}<form method="POST" action="?/track"><input type="hidden" name="jobId" value={job.id}/><button class="primary" type="submit">Track</button></form></div>
      </div>
      {#if job.description}<p class="mt-4 line-clamp-3 text-sm leading-6 text-[#4d625e]">{job.description.slice(0,700)}</p>{/if}
      <div class="mt-4 grid gap-3 border-t border-[#e7eeeb] pt-4 md:grid-cols-2">
        <div><p class="text-xs font-bold uppercase tracking-wide text-[#637673]">Why it matched</p><ul class="mt-2 list-disc space-y-1 pl-5 text-sm text-[#435653]">{#each safeArray(job.reasons_json) as reason}<li>{reason}</li>{/each}</ul></div>
        <div><p class="text-xs font-bold uppercase tracking-wide text-[#637673]">Things to verify</p><ul class="mt-2 list-disc space-y-1 pl-5 text-sm text-[#435653]">{#each safeArray(job.concerns_json) as concern}<li>{concern}</li>{/each}</ul></div>
      </div>
      <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#e7eeeb] pt-3">
        <p class="text-xs text-[#637673]">{job.source_posted_at?'Source date: '+new Date(job.source_posted_at).toLocaleDateString():'Source posting date not supplied'}</p>
        <div class="flex gap-2"><form method="POST" action="?/disposition"><input type="hidden" name="jobId" value={job.id}/><input type="hidden" name="state" value="saved"/><button class="secondary" type="submit">{job.disposition==='saved'?'Saved':'Save'}</button></form><form method="POST" action="?/disposition"><input type="hidden" name="jobId" value={job.id}/><input type="hidden" name="state" value="hidden"/><button class="secondary" type="submit">Dismiss</button></form></div>
      </div>
    </article>
  {/each}</div>
{:else}
  <section class="card p-10 text-center"><h2 class="text-xl font-bold">No job matches yet</h2><p class="mx-auto mt-2 max-w-xl text-sm leading-6 text-[#637673]">Configure a Greenhouse or Lever employer board, run a search, or add a job manually.</p><a class="primary mt-5" href="/sources">Configure job sources</a></section>
{/if}
