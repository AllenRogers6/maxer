<script lang="ts">
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  export let data:PageData;
  let categories=[...data.categories];
  let name='';
  let color='#0D9488';
  let busy=false;
  let notice='';
  let error='';
  async function create(event:SubmitEvent){
    event.preventDefault();busy=true;notice='';error='';
    try{
      const response=await fetch('/api/categories',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,color})});
      const result=await response.json() as {error?:string};
      if(!response.ok)throw new Error(result.error??'Category could not be created.');
      location.reload();
    }catch(reason){error=reason instanceof Error?reason.message:'Category could not be created.'}
    finally{busy=false}
  }
  async function save(category:(typeof categories)[number]){
    error='';notice='';
    try{
      const response=await fetch('/api/categories/'+category.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({name:category.name,color:category.color})});
      const result=await response.json() as {error?:string};
      if(!response.ok)throw new Error(result.error??'Category could not be saved.');
      notice='Category updated.';
    }catch(reason){error=reason instanceof Error?reason.message:'Category could not be saved.'}
  }
  async function remove(category:(typeof categories)[number]){
    if(!window.confirm('Delete the custom category "'+category.name+'"? Jobs assigned to it will keep any other categories.'))return;
    const response=await fetch('/api/categories/'+category.id,{method:'DELETE'});
    if(response.ok)categories=categories.filter(item=>item.id!==category.id);
    else error='This category could not be deleted.';
  }
  async function assignSuggested(category:(typeof categories)[number]){
    notice='';error='';
    try{
      const response=await fetch('/api/categories/'+category.id+'/suggest',{method:'POST'});
      const result=await response.json() as {assigned?:number;error?:string};
      if(!response.ok)throw new Error(result.error??'Automatic assignment failed.');
      notice=(result.assigned??0)+' jobs assigned to '+category.name+'.';
    }catch(reason){error=reason instanceof Error?reason.message:'Automatic assignment failed.'}
  }
</script>
<svelte:head><title>Job categories · Maxer</title></svelte:head>
<main class="content standalone category-page">
  <PageHeader eyebrow="ORGANIZE YOUR JOB SEARCH" title="Job categories" description="Group job postings into built-in and custom categories. Maxer suggests built-in categories from job titles and descriptions; you control your own assignments.">
    <svelte:fragment slot="actions"><a class="secondary" href="/insights">View trends</a></svelte:fragment>
  </PageHeader>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <Card padding="lg">
    <h2>Create a custom category</h2>
    <form class="create-category-form" onsubmit={create}>
      <label>Category name<input bind:value={name} maxlength="60" placeholder="e.g. Entry-level security roles" required/></label>
      <label>Color<input type="color" bind:value={color}/></label>
      <button class="primary" type="submit" disabled={busy||!name.trim()}>{busy?'Creating…':'Create category'}</button>
    </form>
  </Card>
  <section class="category-grid">
    {#each categories as category (category.id)}
      <Card padding="md" className="category-card">
        <div class="category-card-heading"><span class="category-color" style={'--category-color:'+category.color}></span><div><strong>{category.name}</strong><small>{category.jobCount} job postings</small></div>{#if category.isBuiltin}<Badge>Built in</Badge>{:else}<Badge tone="info">Custom</Badge>{/if}</div>
        {#if !category.isBuiltin}
          <div class="category-edit-controls">
            <label>Name<input bind:value={category.name} maxlength="60"/></label>
            <label>Color<input type="color" bind:value={category.color}/></label>
            <div class="category-actions"><button class="secondary" type="button" onclick={()=>save(category)}>Save</button><button class="quiet-button" type="button" onclick={()=>remove(category)}>Delete</button></div>
          </div>
        {:else}
          <p class="fine-print">Automatically suggested from job-title and description keywords.</p>
        {/if}
      </Card>
    {/each}
  </section>
</main>
