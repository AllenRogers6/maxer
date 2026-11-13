<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  export let data:PageData;
  type Plugin=PageData['plugins'][number];
  let plugins=[...data.plugins];
  let name='';
  let version='1.0.0';
  let description='';
  let matchTermsText='';
  let excludeTermsText='';
  let scoreAdjustment=0;
  let badge='';
  let categorySlugs:string[]=[];
  let selected:Plugin|null=null;
  let dialogOpen=false;
  let busy=false;
  let error='';
  let notice='';
  let importing=false;
  let pendingPlugin: Plugin | null = null;
  let deleteDialogOpen = false;
  const lines=(value:string)=>value.split(/\r?\n/).map(item=>item.trim()).filter(Boolean).slice(0,20);
  function openPlugin(plugin:Plugin){
    selected={...plugin,rules:{...plugin.rules}};
    name=plugin.name;version=plugin.version;description=plugin.description;
    matchTermsText=plugin.rules.matchTerms.join('\n');excludeTermsText=plugin.rules.excludeTerms.join('\n');
    scoreAdjustment=plugin.rules.scoreAdjustment;badge=plugin.rules.badge;categorySlugs=[...plugin.rules.categorySlugs];
    dialogOpen=true;
  }
  async function save(event:SubmitEvent){
    event.preventDefault();busy=true;error='';notice='';
    const payload={name,version,description,rules:{matchTerms:lines(matchTermsText),excludeTerms:lines(excludeTermsText),scoreAdjustment:Number(scoreAdjustment),badge,categorySlugs}};
    try{
      const response=await fetch(selected?'/api/plugins/'+selected.id:'/api/plugins',{method:selected?'PATCH':'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json() as {error?:string};
      if(!response.ok)throw new Error(result.error??'Plugin could not be saved.');
      location.reload();
    }catch(reason){error=reason instanceof Error?reason.message:'Plugin could not be saved.'}
    finally{busy=false}
  }
  async function toggle(plugin:Plugin){
    const payload={name:plugin.name,version:plugin.version,description:plugin.description,rules:plugin.rules,enabled:!plugin.enabled};
    const response=await fetch('/api/plugins/'+plugin.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
    if(response.ok)plugins=plugins.map(item=>item.id===plugin.id?{...item,enabled:!item.enabled}:item);
    else error='Plugin state could not be updated.';
  }
  function remove(plugin:Plugin){
    pendingPlugin = plugin;
    deleteDialogOpen = true;
  }
  async function confirmRemove(){
    if(!pendingPlugin)return;
    const plugin = pendingPlugin;
    deleteDialogOpen = false;
    const response=await fetch('/api/plugins/'+plugin.id,{method:'DELETE'});
    if(response.ok)plugins=plugins.filter(item=>item.id!==plugin.id);else error='Plugin could not be deleted.';
    pendingPlugin = null;
  }
  async function importPluginFile(event:Event){
    const input=event.currentTarget as HTMLInputElement;
    const file=input.files?.[0];
    input.value='';
    if(!file)return;
    if(file.size>65536){error='Plugin files must be 64 KB or smaller.';return}
    importing=true;error='';
    try{
      const manifest=JSON.parse(await file.text()) as unknown;
      const response=await fetch('/api/plugins',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(manifest)});
      const result=await response.json() as {error?:string};
      if(!response.ok)throw new Error(result.error??'Plugin import was rejected.');
      location.reload();
    }catch(reason){error=reason instanceof Error?reason.message:'Plugin file is invalid.'}
    finally{importing=false}
  }
    function createNew(){selected=null;name='';version='1.0.0';description='';matchTermsText='';excludeTermsText='';scoreAdjustment=0;badge='';categorySlugs=[];dialogOpen=true}
</script>
<svelte:head><title>User plugins · Maxer</title></svelte:head>
<main class="content standalone plugins-page">
  <PageHeader eyebrow="EXTEND YOUR WORKSPACE" title="User plugins" description="Create reusable rule packs that customize job scoring, labels, and automatic categories without giving plugin rules access to secrets or system commands.">
    <svelte:fragment slot="actions"><button class="primary" type="button" onclick={createNew}>Create plugin</button></svelte:fragment>
  </PageHeader>
  <DisclosureSection id="plugin-import" title="Advanced plugin tools" summary="Import a plugin definition from a JSON file" tier="advanced" description="Only import JSON definitions from trusted sources. Maxer accepts validated rules and does not execute plugin scripts.">
    <label class="secondary import-plugin-control">{importing?'Importing…':'Import plugin'}<input type="file" accept=".json,application/json" onchange={importPluginFile} disabled={importing}/></label>
  </DisclosureSection>
  <Card padding="lg" className="plugin-safety">
    <div class="section-heading"><div><h2>Restricted plugin capabilities</h2><p>Plugins use validated JSON rules, not executable scripts.</p></div><Badge tone="success">Sandboxed rules</Badge></div>
    <div class="plugin-capability-grid"><span>Adjust match score by −20 to +20</span><span>Add a result badge</span><span>Assign existing categories</span></div>
    <p class="fine-print">Plugins cannot access the filesystem, network, credential vault, browser sessions, employer permissions, screening answers, or application submission. Arbitrary JavaScript plugins are deliberately not supported because they would execute code with Maxer's local-process privileges.</p>
  </Card>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if plugins.length}
    <section class="plugin-grid">
      {#each plugins as plugin (plugin.id)}
        <Card padding="md" className="plugin-card">
          <div class="plugin-card-heading"><div><strong>{plugin.name}</strong><small>v{plugin.version} · {plugin.description||'No description'}</small></div><Badge tone={plugin.enabled?'success':'neutral'}>{plugin.enabled?'Enabled':'Disabled'}</Badge></div>
          <div class="chip-list">{#if plugin.rules.matchTerms.length}<Badge>{plugin.rules.matchTerms.length} match terms</Badge>{/if}{#if plugin.rules.excludeTerms.length}<Badge>{plugin.rules.excludeTerms.length} exclusions</Badge>{/if}{#if plugin.rules.scoreAdjustment!==0}<Badge tone="info">{plugin.rules.scoreAdjustment>0?'+':''}{plugin.rules.scoreAdjustment} score</Badge>{/if}{#if plugin.rules.badge}<Badge>{plugin.rules.badge}</Badge>{/if}</div>
          <div class="plugin-card-actions"><button class="primary" type="button" onclick={()=>openPlugin(plugin)}>Configure</button><a class="secondary" href={'/api/plugins/'+plugin.id+'/export'} download="maxer-plugin.json">Export JSON</a><DisclosureSection id={'plugin-behavior-' + plugin.id} title="Advanced" summary={plugin.enabled ? 'Enabled · change scoring behavior or delete this plugin' : 'Disabled · enable or delete this plugin'} tier="advanced" description="Enabling or disabling changes how jobs are scored and labeled. Deleting removes this plugin's rules.">
            <div class="plugin-card-actions-advanced"><button class="secondary" type="button" onclick={()=>toggle(plugin)}>{plugin.enabled?'Disable':'Enable'}</button><button class="quiet-button" type="button" onclick={()=>remove(plugin)}>Delete</button></div>
          </DisclosureSection></div>
        </Card>
      {/each}
    </section>
  {:else}
    <div class="empty-state"><h2>No plugins installed</h2><p>Create a custom rule plugin to tune role matching, add labels, or apply categories to jobs.</p><button class="primary" type="button" onclick={createNew}>Create your first plugin</button></div>
  {/if}
  <Dialog bind:open={dialogOpen} title={selected?'Configure plugin':'Create plugin'} description="A plugin runs only after you enable it. The rules are validated and limited to job-search behavior.">
    <form class="plugin-editor-form" onsubmit={save}>
      <label>Plugin name<input bind:value={name} maxlength="80" required/></label>
      <label>Version<input bind:value={version} maxlength="32" required/></label>
      <label>Description<textarea bind:value={description} rows="2" maxlength="500"></textarea></label>
      <DisclosureSection id="plugin-rules" title="Advanced matching rules" summary="Set match and exclude terms, score adjustments, badges, and categories" tier="advanced" description="Plugin rules change how jobs are scored and labeled. Review each rule before enabling a plugin.">
      <label>Match terms · every term must appear<textarea bind:value={matchTermsText} rows="4" placeholder="junior\nentry level\ntraining provided"></textarea></label>
      <p class="fine-print">Enter one term per line. Leave blank to match every job. Exclusion terms always take priority.</p>
      <label>Exclude terms · any match blocks plugin effects<textarea bind:value={excludeTermsText} rows="3" placeholder="senior\nprincipal\n10+ years"></textarea></label>
      <label>Score adjustment · −20 to +20<input type="number" min="-20" max="20" bind:value={scoreAdjustment}/></label>
      <label>Result badge (optional)<input bind:value={badge} maxlength="32" placeholder="Entry-level friendly"/></label>
      <fieldset><legend>Automatically assign categories</legend>
        {#each data.categories as category}
          <label class="check-option"><input type="checkbox" checked={categorySlugs.includes(category.slug)} onchange={(event)=>categorySlugs=event.currentTarget.checked?[...categorySlugs,category.slug]:categorySlugs.filter(slug=>slug!==category.slug)} /><span>{category.name}</span></label>
        {/each}
      </fieldset>
      </DisclosureSection>
      <div class="job-actions"><button class="primary" type="submit" disabled={busy}>{busy?'Saving…':selected?'Save plugin':'Create plugin'}</button><button class="quiet-button" type="button" onclick={()=>dialogOpen=false}>Cancel</button></div>
    </form>
  </Dialog>
  <Dialog bind:open={deleteDialogOpen} title="Delete plugin?" description="This plugin's rules and scoring adjustments will no longer apply to matching jobs.">
    {#if pendingPlugin}
      <p>Delete <strong>{pendingPlugin.name}</strong>?</p>
      <div class="job-actions"><button class="danger-button" type="button" onclick={confirmRemove}>Delete plugin</button><button class="secondary" type="button" onclick={() => { deleteDialogOpen=false; pendingPlugin=null; }}>Cancel</button></div>
    {/if}
  </Dialog>
</main>
