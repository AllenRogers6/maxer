<script lang="ts">
  import type { PageProps } from './$types';
  let {data,form}:PageProps=$props();
  const labels:Record<string,string>={saved:'Saved',preparing:'Preparing',ready:'Ready to apply',applied:'Applied',assessment:'Assessment requested',interview_requested:'Interview requested',interview_scheduled:'Interview scheduled',offer:'Offer received',rejected:'Rejected',withdrawn:'Withdrawn',closed:'Closed / no response'};
  const dateValue=(time:number|null)=>time?new Date(time).toLocaleDateString():'No follow-up';
  const inputDate=(time:number|null)=>time?new Date(time).toISOString().slice(0,10):'';
</script>
<div class="mb-7"><p class="mb-2 text-sm font-bold uppercase tracking-[.16em] text-[#0f766e]">Pipeline</p><h1 class="text-3xl font-bold tracking-tight">Applications</h1><p class="mt-2 text-[#637673]">Track job applications and follow-ups. A job is only marked submitted when you explicitly record that status.</p></div>
{#if form&&'error' in form}<p class="mb-4 text-sm text-red-700" role="alert">{form.error}</p>{/if}
{#if form&&'updated' in form}<p class="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Application updated.</p>{/if}
{#if data.applications.length}
  <div class="grid gap-4">{#each data.applications as application}
    <article class="card grid gap-4 p-5 lg:grid-cols-[1fr_1.2fr]">
      <div><h2 class="text-lg font-bold">{application.title}</h2><p class="mt-1 font-semibold text-[#435653]">{application.company}</p><p class="mt-1 text-sm text-[#637673]">{application.location??'Location not provided'}</p><p class="mt-3 text-sm text-[#637673]">Follow-up: {dateValue(application.follow_up_at)}</p>{#if application.applied_at}<p class="mt-1 text-sm text-[#637673]">Applied: {new Date(application.applied_at).toLocaleDateString()}</p>{/if}</div>
      <form method="POST" action="?/update" class="grid gap-3 sm:grid-cols-2"><input type="hidden" name="id" value={application.id}/>
        <div class="field"><label for={'status-'+application.id}>Status</label><select class="control" id={'status-'+application.id} name="status">{#each Object.entries(labels) as [value,label]}<option {value} selected={application.status===value}>{label}</option>{/each}</select></div>
        <div class="field"><label for={'follow-'+application.id}>Follow-up date</label><input class="control" id={'follow-'+application.id} name="followUp" type="date" value={inputDate(application.follow_up_at)}/></div>
        <div class="field sm:col-span-2"><label for={'notes-'+application.id}>Notes</label><textarea class="control min-h-20" id={'notes-'+application.id} name="notes" maxlength="3000">{application.notes??''}</textarea></div>
        <div class="sm:col-span-2 flex justify-end"><button class="primary" type="submit">Save update</button></div>
      </form>
    </article>
  {/each}</div>
{:else}<section class="card p-10 text-center"><h2 class="text-xl font-bold">No applications tracked</h2><p class="mx-auto mt-2 max-w-lg text-sm leading-6 text-[#637673]">Open a job match and select Track to add it to your application pipeline.</p><a class="primary mt-5" href="/jobs">Browse job matches</a></section>{/if}
