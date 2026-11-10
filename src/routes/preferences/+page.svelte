<script lang="ts">
  import type { PageProps } from './$types';
  let {data,form}:PageProps=$props();
  const p=data.preferences,dollars=p.minimum_pay_cents==null?'':String(p.minimum_pay_cents/100);
</script>
<div class="mb-7"><p class="mb-2 text-sm font-bold uppercase tracking-[.16em] text-[#0f766e]">Personalization</p><h1 class="text-3xl font-bold tracking-tight">Search preferences</h1><p class="mt-2 text-[#637673]">Hard exclusions and ranking settings affect future searches. Unknown job details are not treated as confirmed mismatches.</p></div>
{#if form&&'error' in form}<p class="mb-4 text-sm text-red-700" role="alert">{form.error}</p>{/if}
{#if form&&'saved' in form}<p class="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Preferences saved.</p>{/if}
<form method="POST" action="?/save" class="grid gap-5 lg:grid-cols-2">
  <section class="card grid gap-4 p-6"><h2 class="text-lg font-bold">Location</h2>
    <div class="field"><label for="location">Search area</label><input class="control" id="location" name="location" maxlength="160" value={p.location_text} required /></div>
    <div class="field"><label for="radius">Preferred commute radius (miles)</label><input class="control" id="radius" name="radius" type="number" min="1" max="150" value={p.radius_miles} required /><p class="text-xs text-[#637673]">Stored as a preference. Current connectors do not provide reliable coordinates for distance filtering.</p></div>
    <div class="field"><label for="minimumPay">Minimum pay target (USD/hour, optional)</label><input class="control" id="minimumPay" name="minimumPay" type="number" min="0" max="1000000" step="0.01" value={dollars} placeholder="No minimum" /><p class="text-xs text-[#637673]">Current employer-board connectors do not expose structured pay data, so Maxer flags pay as unverified rather than filtering on this value.</p></div>
  </section>
  <section class="card grid gap-4 p-6"><h2 class="text-lg font-bold">Employment type</h2>
    {#each [{value:'fulltime',label:'Full-time'},{value:'parttime',label:'Part-time'},{value:'contract',label:'Contract'}] as item}<label class="flex items-center gap-3 text-sm"><input type="checkbox" name="employmentTypes" value={item.value} checked={p.employmentTypes.includes(item.value)}/>{item.label}</label>{/each}
    <div class="border-t border-[#e7eeeb] pt-4"><h3 class="mb-3 font-semibold">Work arrangement</h3>
      {#each [{value:'onsite',label:'On-site'},{value:'hybrid',label:'Hybrid'},{value:'remote',label:'Remote'}] as item}<label class="mb-3 flex items-center gap-3 text-sm"><input type="checkbox" name="workArrangements" value={item.value} checked={p.workArrangements.includes(item.value)}/>{item.label}</label>{/each}
    </div>
  </section>
  <section class="card grid gap-4 p-6"><h2 class="text-lg font-bold">Additional filters</h2>
    <label class="flex items-start gap-3 text-sm"><input type="checkbox" name="includeTemporary" checked={Boolean(p.include_temporary)}/><span><strong>Include temporary and seasonal roles</strong><span class="mt-1 block text-[#637673]">Otherwise obvious temporary/staffing listings are excluded.</span></span></label>
    <label class="flex items-start gap-3 text-sm"><input type="checkbox" name="includeContract" checked={Boolean(p.include_contract)}/><span><strong>Include contractor and freelance roles</strong><span class="mt-1 block text-[#637673]">Otherwise likely 1099 and contract roles are excluded.</span></span></label>
  </section>
  <section class="card grid gap-4 p-6"><h2 class="text-lg font-bold">Scheduled searches</h2>
    <label class="flex items-start gap-3 text-sm"><input type="checkbox" name="autoSearch" checked={Boolean(p.auto_search)}/><span><strong>Enable automatic searches</strong><span class="mt-1 block text-[#637673]">Requires the separate Maxer worker process to be running.</span></span></label>
    <div class="field"><label for="interval">Repeat interval (minutes)</label><input class="control" id="interval" name="interval" type="number" min="60" max="10080" step="60" value={p.search_interval_minutes} required /></div>
  </section>
  <div class="flex justify-end lg:col-span-2"><button class="primary" type="submit">Save preferences</button></div>
</form>
