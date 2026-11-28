<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  export let data:PageData;
  let categories=[...data.categories];
  let name='';
  let color='#0D9488';
  let busy=false;
  let savingCategoryId = '';
  let deletingCategory = false;
  let notice='';
  let error='';
  let pendingCategory: (typeof categories)[number] | null = null;
  let deleteDialogOpen = false;
  $: categoryMetrics = [
    { label: 'Total categories', count: categories.length, detail: 'Built-in and custom labels' },
    { label: 'Built in', count: categories.filter((category) => category.isBuiltin).length, detail: 'Suggested from job content' },
    { label: 'Custom', count: categories.filter((category) => !category.isBuiltin).length, detail: 'Created by you' }
  ];
  async function create(event:SubmitEvent){
    event.preventDefault();busy=true;notice='';error='';
    try{
      const response=await fetch('/api/categories',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,color})});
      const result=await response.json() as {error?:string};
      if(!response.ok)throw new Error(result.error??'Category could not be created.');
      await invalidateAll();
      categories = [...data.categories];
      name = '';
      notice = 'Category created.';
    }catch(reason){error=reason instanceof Error?reason.message:'Category could not be created.'}
    finally{busy=false}
  }
  async function save(category:(typeof categories)[number]){
    if (savingCategoryId) return;
    savingCategoryId = category.id;
    error='';notice='';
    try{
      const response=await fetch('/api/categories/'+encodeURIComponent(category.id),{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({name:category.name,color:category.color})});
      const result=await response.json() as {error?:string};
      if(!response.ok)throw new Error(result.error??'Category could not be saved.');
      notice='Category updated.';
    }catch(reason){error=reason instanceof Error?reason.message:'Category could not be saved.'}
    finally { savingCategoryId = ''; }
  }
  function remove(category:(typeof categories)[number]) {
    pendingCategory = category;
    deleteDialogOpen = true;
  }
  async function confirmRemove() {
    if (!pendingCategory || deletingCategory) return;
    const category = pendingCategory;
    deletingCategory = true;
    error = '';
    notice = '';
    try {
      const response = await fetch('/api/categories/'+encodeURIComponent(category.id),{method:'DELETE'});
      const result = await response.json() as {error?:string};
      if(!response.ok) throw new Error(result.error ?? 'This category could not be deleted.');
      categories=categories.filter(item=>item.id!==category.id);
      notice='Category deleted.';
      deleteDialogOpen = false;
      pendingCategory = null;
    } catch (reason) {
      error = reason instanceof Error ? reason.message : 'This category could not be deleted.';
    } finally {
      deletingCategory = false;
    }
  }
</script>
<svelte:head><title>Job categories · Maxer</title></svelte:head>
<main class="content standalone category-page">
  <PageHeader eyebrow="ORGANIZE YOUR JOB SEARCH" title="Job categories" description="Group job postings into built-in and custom categories. Maxer suggests built-in categories from job titles and descriptions; you control your own assignments.">
    <svelte:fragment slot="actions">

    <a  class="primary" href="#create-category">Create category</a>
    <a  class="quiet-button" href="/insights">View trends</a>
    </svelte:fragment>
  </PageHeader>
  <section class="category-summary" aria-label="Category overview">
    {#each categoryMetrics as metric}
      <article><span>{metric.label}</span><strong>{metric.count}</strong><small>{metric.detail}</small></article>
    {/each}
  </section>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div id="create-category" class="category-create-anchor">
    <Card padding="lg" className="category-create-panel">
      <h2>Create a custom category</h2>
      <form class="create-category-form" onsubmit={create}>
        <label>Category name<input bind:value={name} maxlength="60" placeholder="e.g. Entry-level security roles" required/></label>
        <label>Color<input type="color" bind:value={color}/></label>
        <button class="primary" type="submit" disabled={busy||!name.trim()}>{busy?'Creating…':'Create category'}</button>
      </form>
    </Card>
  </div>
  <section class="category-grid" id="category-list" aria-label="Available job categories">
    {#each categories as category (category.id)}
      <Card padding="md" className="category-card">
        <div class="category-card-heading"><span class="category-color" style={'--category-color:'+category.color}></span><div><strong>{category.name}</strong><small>{category.jobCount} job postings</small></div>{#if category.isBuiltin}<Badge>Built in</Badge>{:else}<Badge tone="info">Custom</Badge>{/if}</div>
        {#if !category.isBuiltin}
          <div class="category-edit-controls">
            <label>Name<input bind:value={category.name} maxlength="60"/></label>
            <DisclosureSection id={'category-color-' + category.id} title="More options" summary="Customize this category's color" tier="more">
              <label>Color<input type="color" bind:value={category.color}/></label>
            </DisclosureSection>
            <div class="category-actions"><button class="secondary" type="button" onclick={()=>save(category)} disabled={savingCategoryId === category.id || !category.name.trim()}>{savingCategoryId === category.id ? 'Saving…' : 'Save'}</button><DisclosureSection id={'category-delete-' + category.id} title="Advanced" summary="Delete this custom category" tier="advanced" description="Deleting a custom category removes its label from jobs. Other job details and saved application records remain.">
                <button class="quiet-button" type="button" onclick={()=>remove(category)}>Delete</button>
              </DisclosureSection></div>
          </div>
        {:else}
          <p class="fine-print">Automatically suggested from job-title and description keywords.</p>
        {/if}
      </Card>
    {/each}
  </section>
  <Dialog bind:open={deleteDialogOpen} title="Delete category?" description="Jobs assigned to this custom category will retain their other categories.">
    {#if pendingCategory}
      <p>Delete <strong>{pendingCategory.name}</strong>?</p>
      <div class="job-actions"><button class="danger-button" type="button" onclick={confirmRemove} disabled={deletingCategory}>{deletingCategory ? 'Deleting…' : 'Delete category'}</button><button class="secondary" type="button" onclick={() => { deleteDialogOpen=false; pendingCategory=null; }}>Cancel</button></div>
    {/if}
  </Dialog>
<style>
  .category-page { display: grid; gap: 16px; }
  .category-page :global(.ui-page-header) { margin-bottom: 0; }
  .category-page :global(.ui-page-description) { max-width: 760px; }
  .category-summary { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 10px; }
  .category-summary article { display: grid; gap: 5px; padding: 14px 16px; border: 1px solid var(--mx-border); border-radius: 14px; background: var(--mx-surface); box-shadow: var(--mx-shadow-soft); }
  .category-summary span { color: var(--mx-muted); font-size: 10px; font-weight: 750; }
  .category-summary strong { color: var(--mx-text); font-size: 24px; font-weight: 820; letter-spacing: -.05em; font-variant-numeric: tabular-nums; }
  .category-summary small { color: var(--mx-muted); font-size: 10px; }
  .category-create-panel,.category-grid { scroll-margin-top: 22px; }
  @media (max-width: 640px) {
    .category-page :global(.ui-page-actions) { width: 100%; }
    .category-page :global(.ui-page-actions a) { flex: 1; }
    .category-summary { gap: 7px; }
    .category-summary article { padding: 11px; }
    .category-summary strong { font-size: 20px; }
  }
</style>

</main>
