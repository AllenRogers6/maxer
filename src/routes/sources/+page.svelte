<script lang="ts">
  import type { PageProps } from './$types';
  let {data,form}:PageProps=$props();
</script>
<div class="mb-7"><p class="mb-2 text-sm font-bold uppercase tracking-[.16em] text-[#0f766e]">Integrations</p><h1 class="text-3xl font-bold tracking-tight">Job sources</h1><p class="mt-2 max-w-3xl text-[#637673]">Connect public employer career boards. Each integration searches only the employer board you configure; it is not a universal job-board search.</p></div>
{#if form&&'error' in form}<p class="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{form.error}</p>{/if}
{#if form&&'added' in form}<p class="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Employer board added.</p>{/if}
{#if form&&'search' in form}
  <section class="mb-5 rounded-xl border border-[#d8e8e2] bg-white p-4">
    <p class="font-semibold">Search completed: {form.search.resultCount} matching postings from {form.search.sourceCount} sources.</p>
    {#if form.search.errors.length}<ul class="mt-2 list-disc pl-5 text-sm text-red-700">{#each form.search.errors as error}<li>{error}</li>{/each}</ul>{/if}
    <a class="mt-3 inline-flex secondary" href="/jobs">Review results</a>
  </section>
{/if}
<div class="grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
  <section class="card p-6">
    <div class="mb-4 flex items-center justify-between gap-3"><h2 class="text-lg font-bold">Configured boards</h2><span class="tag">{data.sources.length} total</span></div>
    {#if data.sources.length}
      <div class="divide-y divide-[#e7eeeb]">{#each data.sources as source}
        <div class="flex flex-wrap items-center justify-between gap-3 py-4">
          <div class="min-w-0"><p class="font-semibold">{source.name}</p><p class="mt-1 text-xs text-[#637673]">{source.type==='greenhouse'?'Greenhouse':'Lever'} · {source.board_id}</p><p class="mt-1 text-xs text-[#637673]">{source.enabled?'Enabled':'Disabled'}{source.last_success_at?' · Last successful check '+new Date(source.last_success_at).toLocaleString():''}</p>{#if source.last_error}<p class="mt-1 text-xs text-red-700">{source.last_error}</p>{/if}</div>
          <div class="flex gap-2"><form method="POST" action="?/toggle"><input type="hidden" name="id" value={source.id}/><button class="secondary" type="submit">{source.enabled?'Disable':'Enable'}</button></form><form method="POST" action="?/remove"><input type="hidden" name="id" value={source.id}/><button class="secondary text-red-700" type="submit">Remove</button></form></div>
        </div>
      {/each}</div>
    {:else}<p class="py-6 text-sm leading-6 text-[#637673]">No employer boards configured yet. Add a Greenhouse board token or Lever site identifier to begin.</p>{/if}
    <form method="POST" action="?/search" class="mt-4 border-t border-[#e7eeeb] pt-5"><button class="primary" type="submit" disabled={data.sources.filter((source)=>source.enabled).length===0}>Run search now</button><p class="mt-2 text-xs text-[#637673]">Sources are queried independently. A failing source will not discard successful results from others.</p></form>
  </section>
  <section class="card p-6"><h2 class="mb-4 text-lg font-bold">Add employer board</h2>
    <form method="POST" action="?/add" class="grid gap-4">
      <div class="field"><label for="type">Platform</label><select class="control" id="type" name="type"><option value="greenhouse">Greenhouse</option><option value="lever">Lever</option></select></div>
      <div class="field"><label for="name">Employer name</label><input class="control" id="name" name="name" maxlength="120" placeholder="Example: Acme Inc." required /></div>
      <div class="field"><label for="boardId">Board identifier</label><input class="control" id="boardId" name="boardId" maxlength="100" placeholder="Example: acme" required /><p class="text-xs leading-5 text-[#637673]">Use the token in the employer's Greenhouse URL or site identifier in its Lever URL. Do not enter a full URL or credentials.</p></div>
      <button class="primary" type="submit">Add source</button>
    </form>
    <div class="mt-6 border-t border-[#e7eeeb] pt-5 text-sm leading-6 text-[#637673]"><p><strong>Greenhouse:</strong> board token from the employer's hosted job board.</p><p class="mt-2"><strong>Lever:</strong> site identifier from jobs.lever.co/identifier.</p><p class="mt-2">Manual capture is available from the Jobs page.</p></div>
  </section>
</div>
