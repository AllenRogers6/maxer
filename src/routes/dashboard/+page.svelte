<script lang="ts">
  import type { PageProps } from './$types';
  let {data}:PageProps=$props();
  const items=[
    {label:'Available job records',value:data.stats.jobs,href:'/jobs'},
    {label:'Saved jobs',value:data.stats.saved,href:'/jobs?state=saved'},
    {label:'Applications',value:data.stats.applications,href:'/applications'},
    {label:'Active applications',value:data.stats.active,href:'/applications'}
  ];
</script>
<div class="mb-7 flex flex-wrap items-end justify-between gap-4">
  <div><p class="mb-2 text-sm font-bold uppercase tracking-[.16em] text-[#0f766e]">Overview</p><h1 class="text-3xl font-bold tracking-tight">Dashboard</h1><p class="mt-2 text-[#637673]">Your job search at a glance.</p></div>
  <a class="primary" href="/sources">Configure sources</a>
</div>
<div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
  {#each items as item}<a class="card block p-5 transition hover:-translate-y-0.5 hover:border-[#8bbdb4]" href={item.href}><p class="text-sm font-semibold text-[#637673]">{item.label}</p><p class="mt-3 text-3xl font-bold tabular-nums">{item.value}</p></a>{/each}
</div>
<div class="mt-6 grid gap-4 lg:grid-cols-2">
  <section class="card p-6"><h2 class="text-lg font-bold">Search setup</h2><p class="mt-2 text-sm leading-6 text-[#637673]">{data.stats.sources} enabled employer boards. Greenhouse and Lever connectors search only boards you configure; they do not cover every job opening.</p><div class="mt-4 flex flex-wrap gap-2"><a class="secondary" href="/sources">Manage sources</a><a class="secondary" href="/preferences">Search preferences</a></div></section>
  <section class="card p-6">
    <h2 class="text-lg font-bold">Latest search</h2>
    {#if data.lastRun}<p class="mt-2 text-sm text-[#637673]">Status: <strong class="text-[#243b37]">{data.lastRun.status}</strong></p><p class="mt-1 text-sm text-[#637673]">Results: {data.lastRun.results_count}</p><p class="mt-1 text-sm text-[#637673]">Started: {new Date(data.lastRun.started_at).toLocaleString()}</p>{#if data.lastRun.error_summary}<p class="mt-2 text-sm text-red-700">{data.lastRun.error_summary}</p>{/if}
    {:else}<p class="mt-2 text-sm leading-6 text-[#637673]">No searches have run yet. Add an employer board, then run your first search.</p>{/if}
    <a class="mt-4 inline-flex secondary" href="/jobs">View jobs</a>
  </section>
</div>
