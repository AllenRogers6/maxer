<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import type { PluginPermission } from '#lib/plugins/types.js';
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
  let sourceCode='';
  let permissions:PluginPermission[]=[];
  const permissionOptions:Array<{id:PluginPermission;label:string;description:string}>=[
    {id:'ui.pages',label:'Custom pages',description:'Add new tools and full pages inside Maxer.'},
    {id:'ui.navigation',label:'Navigation links',description:'Show registered plugin pages in Maxer navigation.'},
    {id:'ui.notifications',label:'Notifications',description:'Show in-app toast notifications.'},
    {id:'jobs.read',label:'Read job data',description:'Read limited job fields and receive job events.'},
    {id:'jobs.modify',label:'Modify saved jobs',description:'Save or hide jobs through Maxer’s existing job controls.'},
    {id:'jobs.decorate',label:'Extend job cards',description:'Add badges or display-only score adjustments.'},
    {id:'applications.read',label:'Read application data',description:'Read limited application status and employer details.'},
    {id:'planner.read',label:'Read planner summaries',description:'Read upcoming planner item titles, types, dates, and completion state.'},
    {id:'networking.read',label:'Read networking summaries',description:'Read contact names, organizations, roles, relationship type, status, and follow-up/last-contacted dates; never private notes or direct contact details.'},
    {id:'storage',label:'Plugin storage',description:'Store small JSON settings in a plugin-specific namespace.'}
  ];
  const starterCode = `Maxer.registerPage({
  id: 'overview',
  title: 'My plugin',
  description: 'A custom page added by this plugin.',
  render({ root, info, data, ui }) {
    const heading = document.createElement('h2');
    heading.textContent = 'Hello from ' + info.name;
    root.append(heading);

    const button = document.createElement('button');
    button.textContent = 'Show a notification';
    button.addEventListener('click', () => ui.toast('Your plugin is running.', 'success'));
    root.append(button);
  }
});

Maxer.on('jobs.decorate', (job) => ({
  badges: job.title.toLowerCase().includes('junior') ? ['Junior role'] : []
}));
`;
  let selected:Plugin|null=null;
  let dialogOpen=false;
  let capabilityApprovalOpen=false;
  let pendingCapabilityDiff:{added:PluginPermission[];removed:PluginPermission[]}|null=null;
  let busy=false;
  let error='';
  let notice='';
  let starterBusyId = '';
  type PackageInspection = {
    manifest: {
      manifestVersion: 1; id?: string; name: string; version: string; author?: string; description: string;
      entryPoint: 'plugin.js'; homepage?: string; repository?: string;
      compatibility: { maxerApiVersion?: number; minVersion?: string; maxVersion?: string };
      permissions: PluginPermission[];
      rules: { matchTerms: string[]; excludeTerms: string[]; scoreAdjustment: number; badge: string; categorySlugs: string[] };
    };
    sourceCode: string;
    assetNames: string[];
    sha256: string;
    compatibility: { compatible: boolean; message: string };
    packageBytes: number;
    inspectionToken: string;
  };
  let packageFile:File|null=null;
  let packageInspection:PackageInspection|null=null;
  let packageDialogOpen=false;
  let fileBusy=false;
  let fileBusyLabel='';
  let grantedPermissions:PluginPermission[]=[];
  let pendingPlugin: Plugin | null = null;
  let deleteDialogOpen = false;
  let starterCodeDialogOpen = false;
  const lines=(value:string)=>value.split(/\r?\n/).map(item=>item.trim()).filter(Boolean).slice(0,20);
  function openPlugin(plugin:Plugin){
    selected={...plugin,rules:{...plugin.rules}};
    name=plugin.name;version=plugin.version;description=plugin.description;
    matchTermsText=plugin.rules.matchTerms.join('\n');excludeTermsText=plugin.rules.excludeTerms.join('\n');
    scoreAdjustment=plugin.rules.scoreAdjustment;badge=plugin.rules.badge;categorySlugs=[...plugin.rules.categorySlugs];
    sourceCode=plugin.sourceCode;permissions=[...plugin.permissions];
    dialogOpen=true;
  }
  async function save(event:SubmitEvent){
    event.preventDefault();
    const existing=selected?.permissions??[];
    const added=permissions.filter((permission)=>!existing.includes(permission));
    const removed=existing.filter((permission)=>!permissions.includes(permission));
    if(selected&&(added.length||removed.length)){
      pendingCapabilityDiff={added,removed};
      capabilityApprovalOpen=true;
      return;
    }
    await persistPlugin();
  }
  async function persistPlugin(){
    busy=true;error='';notice='';
    const payload={name,version,description,rules:{matchTerms:lines(matchTermsText),excludeTerms:lines(excludeTermsText),scoreAdjustment:Number(scoreAdjustment),badge,categorySlugs},sourceCode,permissions};
    try{
      const response=await fetch(selected?'/api/plugins/'+selected.id:'/api/plugins',{method:selected?'PATCH':'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json() as {error?:string};
      if(!response.ok)throw new Error(result.error??'Plugin could not be saved.');
      await invalidateAll();
      plugins = [...data.plugins];
    }catch(reason){error=reason instanceof Error?reason.message:'Plugin could not be saved.'}
    finally{busy=false}
  }
  async function approveCapabilityChange(){
    if(!pendingCapabilityDiff||busy)return;
    capabilityApprovalOpen=false;
    pendingCapabilityDiff=null;
    await persistPlugin();
  }
  function cancelCapabilityChange(){
    capabilityApprovalOpen=false;
    pendingCapabilityDiff=null;
  }
  async function toggle(plugin:Plugin){
    const payload={name:plugin.name,version:plugin.version,description:plugin.description,rules:plugin.rules,sourceCode:plugin.sourceCode,permissions:plugin.permissions,enabled:!plugin.enabled};
    const response=await fetch('/api/plugins/'+plugin.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
    if(response.ok) {
      await invalidateAll();
      plugins = [...data.plugins];
    } else {
      error = 'Plugin state could not be updated.';
    }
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
    if(response.ok) {
      await invalidateAll();
      plugins = [...data.plugins];
    } else {
      error = 'Plugin could not be deleted.';
    }
    pendingPlugin = null;
  }
  async function importLegacyPluginManifest(file:File){
    if(file.size>65536)throw new Error('Legacy plugin manifests must be 64 KB or smaller.');
    const manifest=JSON.parse(await file.text()) as unknown;
    const response=await fetch('/api/plugins',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(manifest)});
    const result=await response.json() as {error?:string};
    if(!response.ok)throw new Error(result.error??'Legacy plugin import was rejected.');
    await invalidateAll();
    plugins = [...data.plugins];
  }
  async function inspectPluginFile(event:Event){
    const input=event.currentTarget as HTMLInputElement;
    const file=input.files?.[0];
    input.value='';
    if(!file)return;
    const filename=file.name.toLowerCase();
    if(filename.endsWith('.json')){
      fileBusy=true;fileBusyLabel='Importing…';error='';
      try{await importLegacyPluginManifest(file)}
      catch(reason){error=reason instanceof Error?reason.message:'Plugin file is invalid.'}
      finally{fileBusy=false;fileBusyLabel=''}
      return;
    }
    if(!filename.endsWith('.maxer-plugin')){error='Select a .maxer-plugin package or a legacy JSON manifest.';return}
    if(file.size>4*1024*1024){error='Plugin packages must be 4 MB or smaller.';return}
    fileBusy=true;fileBusyLabel='Inspecting…';error='';packageInspection=null;
    try{
      const form=new FormData();form.append('package',file,file.name);
      const response=await fetch('/api/plugins/inspect',{method:'POST',body:form});
      const result=await response.json() as PackageInspection & {error?:string};
      if(!response.ok)throw new Error(result.error??'Plugin package could not be inspected.');
      packageFile=file;packageInspection=result;grantedPermissions=[];packageDialogOpen=true;
    }catch(reason){error=reason instanceof Error?reason.message:'Plugin package is invalid.'}
    finally{fileBusy=false;fileBusyLabel=''}
  }
  function toggleGrant(permission:PluginPermission,checked:boolean){
    grantedPermissions=checked?[...new Set([...grantedPermissions,permission])]:grantedPermissions.filter((item)=>item!==permission);
  }
  async function installPackage(){
    if(!packageFile||!packageInspection)return;
    fileBusy=true;fileBusyLabel='Installing…';error='';
    try{
      const form=new FormData();form.append('package',packageFile,packageFile.name);form.append('permissions',JSON.stringify(grantedPermissions));form.append('inspectionToken',packageInspection.inspectionToken);
      const response=await fetch('/api/plugins/install',{method:'POST',body:form});
      const result=await response.json() as {error?:string};
      if(!response.ok)throw new Error(result.error??'Plugin package could not be installed.');
      packageDialogOpen=false;await invalidateAll();
      plugins = [...data.plugins];
    }catch(reason){error=reason instanceof Error?reason.message:'Plugin package could not be installed.'}
    finally{fileBusy=false;fileBusyLabel=''}
  }
  async function installStarter(starterId: string) {
    starterBusyId = starterId;
    error = '';
    notice = '';
    try {
      const response = await fetch('/api/plugins', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ starterId })
      });
      const result = await response.json() as { id?: string; error?: string };
      if (!response.ok || !result.id) throw new Error(result.error ?? 'Plugin starter could not be installed.');
      await invalidateAll();
      plugins = [...data.plugins];
      notice = 'Starter installed disabled. Configure it and review its permissions before enabling it.';
    } catch (reason) {
      error = reason instanceof Error ? reason.message : 'Plugin starter could not be installed.';
    } finally {
      starterBusyId = '';
    }
  }
  function createNew(){selected=null;name='';version='1.0.0';description='';matchTermsText='';excludeTermsText='';scoreAdjustment=0;badge='';categorySlugs=[];sourceCode='';permissions=[];dialogOpen=true}
  function togglePermission(permission:PluginPermission,checked:boolean){permissions=checked?[...new Set([...permissions,permission])]:permissions.filter((item)=>item!==permission)}
  function loadStarterCode(){
    if (!sourceCode.trim()) sourceCode = starterCode;
    else starterCodeDialogOpen = true;
  }
  function confirmStarterCode(){
    sourceCode = starterCode;
    starterCodeDialogOpen = false;
  }
</script>
<svelte:head><title>User plugins · Maxer</title></svelte:head>
<main class="content standalone plugins-page">
  <PageHeader title="User plugins" description="Install rule packs or write JavaScript plugins that add custom pages, extend job cards, react to events, and store plugin-specific settings.">
    <svelte:fragment slot="actions"><label class="secondary import-plugin-control">{fileBusy?fileBusyLabel:'Install from file'}<input type="file" accept=".maxer-plugin,application/zip,.json,application/json" onchange={inspectPluginFile} disabled={fileBusy}/></label><button class="primary" type="button" onclick={createNew}>Create plugin</button></svelte:fragment>
  </PageHeader>
  <p class="fine-print">Install a .maxer-plugin package, or import an older JSON manifest for backward compatibility. New plugins should use .maxer-plugin packages.</p>
  <Card padding="lg" className="plugin-safety">
    <div class="section-heading"><div><h2>Permission-based extensions</h2><p>Code runs in an isolated browser sandbox, not inside the Maxer server process.</p></div><Badge tone="success">Sandboxed runtime</Badge></div>
    <div class="plugin-capability-grid"><span>Register custom plugin pages</span><span>Extend job cards with hooks</span><span>Read limited job/application data</span><span>React to app events</span><span>Use namespaced JSON storage</span><span>Show in-app notifications</span></div>
    <p class="fine-print">Plugins receive no filesystem, Node.js, vault, browser-profile, credential, screening-answer, or submission APIs. Direct network APIs are blocked, but plugin code can navigate its own frame and send data in that URL. This is not a complete network-egress sandbox. Enable only code you wrote or carefully reviewed and trust. Every Maxer API capability is permission-gated.</p>
  </Card>
  {#if notice}<p class="fine-print" role="status">{notice}</p>{/if}
  <section class="plugin-starter-section" aria-labelledby="plugin-starters-title">
    <div class="plugin-starter-heading">
      <div><h2 id="plugin-starters-title">Starter gallery</h2><p>Install a maintained local template as a starting point. Every starter is installed disabled; no remote code or background updates are involved.</p></div>
    </div>
    <div class="plugin-starter-grid">
      {#each data.starters as starter (starter.id)}
        <Card padding="md">
          <div class="plugin-starter-card">
            <div class="plugin-starter-title"><strong>{starter.name}</strong><Badge tone={starter.kind === 'javascript' ? 'info' : 'neutral'}>{starter.kind === 'javascript' ? 'JavaScript' : 'Rule pack'}</Badge></div>
            <p>{starter.description}</p>
            {#if starter.permissions.length}
              <div class="chip-list"><span class="fine-print">Permissions:</span>{#each starter.permissions as permission}<Badge>{permission}</Badge>{/each}</div>
            {:else}
              <p class="fine-print">No executable code or runtime permissions.</p>
            {/if}
            <button class="secondary" type="button" disabled={Boolean(starterBusyId)} onclick={() => installStarter(starter.id)}>{starterBusyId === starter.id ? 'Installing…' : 'Install starter disabled'}</button>
          </div>
        </Card>
      {/each}
    </div>
  </section>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if plugins.length}
    <section class="plugin-grid">
      {#each plugins as plugin (plugin.id)}
        <Card padding="md" className="plugin-card">
          <div class="plugin-card-heading"><div><strong>{plugin.name}</strong><small>v{plugin.version} · {plugin.description||'No description'}</small></div><Badge tone={plugin.enabled?'success':'neutral'}>{plugin.enabled?'Enabled':'Disabled'}</Badge></div>
          <div class="chip-list">{#if plugin.sourceCode}<Badge tone="info">JavaScript plugin</Badge>{/if}{#if plugin.permissions.length}<Badge>{plugin.permissions.length} permissions</Badge>{/if}{#if plugin.rules.matchTerms.length}<Badge>{plugin.rules.matchTerms.length} match terms</Badge>{/if}{#if plugin.rules.excludeTerms.length}<Badge>{plugin.rules.excludeTerms.length} exclusions</Badge>{/if}{#if plugin.rules.scoreAdjustment!==0}<Badge tone="info">{plugin.rules.scoreAdjustment>0?'+':''}{plugin.rules.scoreAdjustment} score</Badge>{/if}{#if plugin.rules.badge}<Badge>{plugin.rules.badge}</Badge>{/if}</div>
          <div class="plugin-card-actions"><button class="primary" type="button" onclick={()=>openPlugin(plugin)}>Configure</button><a class="secondary" href={'/api/plugins/'+plugin.id+'/export'} download={(plugin.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,48)||'maxer-plugin')+'.maxer-plugin'}>Export package</a><DisclosureSection id={'plugin-behavior-' + plugin.id} title="Advanced" summary={plugin.enabled ? 'Enabled · change scoring behavior or delete this plugin' : 'Disabled · enable or delete this plugin'} tier="advanced" description="Enabling or disabling changes how jobs are scored and labeled. Deleting removes this plugin's rules.">
            <div class="plugin-card-actions-advanced"><button class="secondary" type="button" onclick={()=>toggle(plugin)}>{plugin.enabled?'Disable':'Enable'}</button><button class="quiet-button" type="button" onclick={()=>remove(plugin)}>Delete</button></div>
          </DisclosureSection></div>
        </Card>
      {/each}
    </section>
  {:else}
    <div class="empty-state"><h2>No plugins installed</h2><p>Create a custom rule plugin to tune role matching, add labels, or apply categories to jobs.</p><button class="primary" type="button" onclick={createNew}>Create your first plugin</button></div>
  {/if}
  <Dialog bind:open={dialogOpen} title={selected?'Configure plugin':'Create plugin'} description="Plugins are disabled until enabled. Review the code and requested permissions before turning on a JavaScript plugin.">
    <form class="plugin-editor-form" onsubmit={save}>
      <label>Plugin name<input bind:value={name} maxlength="80" required/></label>
      <label>Version<input bind:value={version} maxlength="32" required/></label>
      <label>Description<textarea bind:value={description} rows="2" maxlength="500"></textarea></label>
      <DisclosureSection id="plugin-code" title="JavaScript extension" summary="Write custom pages, event handlers, and job-card extensions" tier="advanced" description="Code runs in a browser sandbox with no network, filesystem, Node.js, or same-origin access. Grant only the permissions the plugin requires.">
        <label>Plugin JavaScript<textarea bind:value={sourceCode} rows="14" maxlength="32768" spellcheck="false" placeholder="Maxer.registerPage(...);"></textarea></label>
        <div class="job-actions"><button class="secondary" type="button" onclick={loadStarterCode}>Insert starter example</button><span class="fine-print">{sourceCode.length.toLocaleString()} / 32,768 characters</span></div>
        {#if selected&&JSON.stringify([...permissions].sort())!==JSON.stringify([...selected.permissions].sort())}
          <p class="fine-print" role="alert">Saving a capability change opens a review of every added and removed grant. Approval saves the plugin disabled; review the updated grants before re-enabling it.</p>
        {/if}
        <fieldset><legend>Requested capabilities</legend>
          {#each permissionOptions as permission}
            <label class="check-option"><input type="checkbox" checked={permissions.includes(permission.id)} onchange={(event)=>togglePermission(permission.id,event.currentTarget.checked)} /><span><strong>{permission.label}</strong><small>{permission.description}</small></span></label>
          {/each}
        </fieldset>
        <p class="fine-print">Select at least one capability for executable code. Unselected capabilities are unavailable at runtime. UI pages need Custom pages; show them in the main menu by also granting Navigation links. Job modifications are limited to saving and hiding postings; they do not change application stages or submit applications.</p>
      </DisclosureSection>
      <DisclosureSection id="plugin-rules" title="Matching rule extensions" summary="Set match and exclude terms, score adjustments, badges, and categories" tier="advanced" description="These declarative rules run in Maxer's validated matching pipeline. JavaScript job-card score adjustments are display-only.">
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
  <Dialog bind:open={capabilityApprovalOpen} title="Review plugin capability changes" description="Compare the exact permission changes before approving. The plugin will be disabled when these changes are saved.">
    {#if pendingCapabilityDiff}
      <div class="plugin-capability-diff">
        <section>
          <h3>Capabilities being added</h3>
          {#if pendingCapabilityDiff.added.length}
            <ul>
              {#each permissionOptions.filter((item)=>pendingCapabilityDiff?.added.includes(item.id)) as permission}
                <li><strong>{permission.label}</strong><small>{permission.description}</small></li>
              {/each}
            </ul>
          {:else}
            <p class="fine-print">No capabilities are being added.</p>
          {/if}
        </section>
        <section>
          <h3>Capabilities being removed</h3>
          {#if pendingCapabilityDiff.removed.length}
            <ul>
              {#each permissionOptions.filter((item)=>pendingCapabilityDiff?.removed.includes(item.id)) as permission}
                <li><strong>{permission.label}</strong><small>{permission.description}</small></li>
              {/each}
            </ul>
          {:else}
            <p class="fine-print">No capabilities are being removed.</p>
          {/if}
        </section>
        <p class="fine-print">Approval saves the updated grants and disables <strong>{selected?.name??'this plugin'}</strong>. It cannot run again until you separately review the new permissions and re-enable it.</p>
        <div class="job-actions">
          <button class="primary" type="button" onclick={approveCapabilityChange} disabled={busy}>Approve changes and save disabled</button>
          <button class="quiet-button" type="button" onclick={cancelCapabilityChange} disabled={busy}>Cancel</button>
        </div>
      </div>
    {/if}
  </Dialog>
  <Dialog bind:open={packageDialogOpen} title="Review plugin package" description="Review self-reported publisher details, compatibility, source code, and each requested capability before installing.">
    {#if packageInspection}
      <div class="plugin-package-review">
        <div class="plugin-package-heading"><div><strong>{packageInspection.manifest.name}</strong><small>Version {packageInspection.manifest.version} · Author (unverified): {packageInspection.manifest.author||'Not provided'}</small></div><Badge tone={packageInspection.compatibility.compatible?'success':'danger'}>{packageInspection.compatibility.compatible?'Compatible':'Incompatible'}</Badge></div>
        <p>{packageInspection.manifest.description||'No description provided.'}</p>
        <p class="fine-print">{packageInspection.compatibility.message}</p>
        {#if packageInspection.manifest.homepage}<p class="fine-print">Homepage: {packageInspection.manifest.homepage}</p>{/if}
        {#if packageInspection.manifest.repository}<p class="fine-print">Source repository: {packageInspection.manifest.repository}</p>{/if}
        <section><h3>Requested capabilities</h3>
          {#if packageInspection.sourceCode.trim()}
            {#if packageInspection.manifest.permissions.length}
              {#each permissionOptions.filter((item)=>packageInspection?.manifest.permissions.includes(item.id)) as permission}
                <label class="check-option"><input type="checkbox" checked={grantedPermissions.includes(permission.id)} onchange={(event)=>toggleGrant(permission.id,event.currentTarget.checked)}/><span><strong>{permission.label}</strong><small>{permission.description}</small></span></label>
              {/each}
            {:else}
              <p class="fine-print">This plugin requests no Maxer API capabilities. Executable plugins must have at least one capability to install.</p>
            {/if}
          {:else}
            <p class="fine-print">This package has no executable JavaScript. It will be installed as a rule plugin without runtime capabilities.</p>
          {/if}
        </section>
        <section><h3>Package contents</h3><p class="fine-print">Entry point: {packageInspection.manifest.entryPoint} · {packageInspection.assetNames.length} assets · {(packageInspection.packageBytes/1024).toFixed(1)} KB</p>
          {#if packageInspection.assetNames.length}<ul>{#each packageInspection.assetNames as asset}<li>{asset}</li>{/each}</ul>{/if}
        </section>
        <details class="plugin-source-review"><summary>Review plugin.js source ({packageInspection.sourceCode.length.toLocaleString()} characters)</summary><pre>{packageInspection.sourceCode||'(empty entry point)'}</pre></details>
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <p class="fine-print">SHA-256: {packageInspection.sha256}</p>
        <p class="fine-print">Installation does not enable the plugin. You must enable it separately after installation. Publisher details are not verified. Review code carefully; iframe sandboxing is not a complete network-egress boundary.</p>
        <div class="job-actions"><button class="primary" type="button" onclick={installPackage} disabled={fileBusy||!packageInspection.compatibility.compatible||(packageInspection.sourceCode.trim().length>0&&grantedPermissions.length===0)}>{fileBusy?'Installing…':'Install plugin'}</button><button class="quiet-button" type="button" onclick={()=>{packageDialogOpen=false;packageFile=null;packageInspection=null;}}>Cancel</button></div>
      </div>
    {/if}
  </Dialog>
  <Dialog bind:open={starterCodeDialogOpen} title="Replace plugin code with starter example?" description="The editor contents will be replaced. Your installed plugin will not change until you save the editor.">
    <p>Any unsaved code currently in the editor will be overwritten. This does not change an installed plugin until you save your changes.</p>
    <div class="job-actions">
      <button class="primary" type="button" onclick={confirmStarterCode}>Replace editor code</button>
      <button class="secondary" type="button" onclick={() => starterCodeDialogOpen = false}>Keep current code</button>
    </div>
  </Dialog>
  <Dialog bind:open={deleteDialogOpen} title="Delete plugin?" description="This plugin's code, permissions, and rules will be removed.">
    {#if pendingPlugin}
      <p>Delete <strong>{pendingPlugin.name}</strong>?</p>
      <div class="job-actions"><button class="danger-button" type="button" onclick={confirmRemove}>Delete plugin</button><button class="secondary" type="button" onclick={() => { deleteDialogOpen=false; pendingPlugin=null; }}>Cancel</button></div>
    {/if}
  </Dialog>
</main>

<style>
  .plugin-starter-section{display:grid;gap:12px}
  .plugin-starter-heading h2{margin:0;font-size:1.05rem}
  .plugin-starter-heading p{margin:.3rem 0 0;color:var(--mx-muted);font-size:.88rem;max-width:76ch}
  .plugin-starter-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px}
  .plugin-starter-card{display:grid;align-content:start;gap:12px}
  .plugin-starter-title{display:flex;align-items:center;justify-content:space-between;gap:10px}
  .plugin-starter-title strong{font-size:.95rem}
  .plugin-starter-card>p{margin:0;color:var(--mx-muted);font-size:.86rem;line-height:1.5}
  .plugin-starter-card button{justify-self:start}
  .plugin-capability-diff{display:grid;gap:14px;min-width:0}
  .plugin-capability-diff section{display:grid;gap:8px;padding:12px;border:1px solid var(--mx-border);border-radius:11px;background:var(--mx-surface-muted)}
  .plugin-capability-diff h3{margin:0;font-size:12px}
  .plugin-capability-diff ul{display:grid;gap:8px;margin:0;padding:0;list-style:none}
  .plugin-capability-diff li{display:grid;gap:3px}
  .plugin-capability-diff li strong{font-size:12px}
  .plugin-capability-diff li small{color:var(--mx-muted);font-size:12px}
  .plugin-package-review{display:grid;gap:14px;min-width:0}
  .plugin-package-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}
  .plugin-package-heading>div{display:grid;gap:4px;min-width:0}
  .plugin-package-heading strong{font-size:15px;overflow-wrap:anywhere}
  .plugin-package-heading small{color:var(--mx-muted);font-size:12px}
  .plugin-package-review>p{margin:0;overflow-wrap:anywhere}
  .plugin-package-review section{display:grid;gap:8px;padding:12px;border:1px solid var(--mx-border);border-radius:11px;background:var(--mx-surface-muted)}
  .plugin-package-review h3{margin:0;font-size:12px}
  .plugin-package-review ul{display:grid;gap:5px;margin:0;padding-left:18px;font-size:12px;overflow-wrap:anywhere}
  .plugin-source-review{border:1px solid var(--mx-border);border-radius:10px;overflow:hidden}
  .plugin-source-review>summary{display:flex;min-height:44px;align-items:center;padding:11px 12px;background:var(--mx-surface-muted);font-size:12px;font-weight:750;cursor:pointer}
  .plugin-source-review pre{max-height:360px;overflow:auto;margin:0;padding:12px;background:var(--mx-surface);font:12px/1.55 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
</style>
