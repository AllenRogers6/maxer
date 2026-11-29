<script lang="ts">
  import { goto } from '$app/navigation';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import { onMount } from 'svelte';
  import { applyThemePreferences, defaultThemePreferences, saveThemePreferences, THEME_PRESETS, type ThemeMode, type ThemePreset } from '#lib/ui/theme.js';
  import { applyInterfaceMode, applyMotionPreference, applyMotionStyle, defaultInterfacePreferences, MOTION_STYLES, saveInterfacePreferences, type InterfaceMode, type MotionStyle } from '#lib/ui/preferences.js';
  import type { PageData } from './$types.js';

  export let data: PageData;
  type SourceDraft = { kind: 'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters'; displayName: string; identifier: string };
  type SetupDraft = {
    themeMode: ThemeMode;
    themePreset: ThemePreset;
    customAccent: string;
    interfaceMode: InterfaceMode;
    animationsEnabled: boolean;
    motionStyle: MotionStyle;
    modelPath: string;
    runtimePath: string;
    enableLocalAi: boolean;
    autoUpdatesEnabled: boolean;
    sources: SourceDraft[];
  };
  const storageKey = 'maxer-first-run-setup-v1';
  let step = 1;
  let busy = false;
  let errorMessage = '';
  let notice = '';
  let draft: SetupDraft = {
    themeMode: 'system',
    themePreset: 'teal',
    customAccent: '#0D9488',
    interfaceMode: 'simple',
    animationsEnabled: true,
    motionStyle: 'fluid',
    modelPath: '',
    runtimePath: '',
    enableLocalAi: false,
    autoUpdatesEnabled: false,
    sources: []
  };
  let prefersReducedMotion = false;
  let sourceKind: SourceDraft['kind'] = 'greenhouse';
  let sourceName = '';
  let sourceIdentifier = '';

  onMount(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<SetupDraft>;
        draft = {
          ...draft,
          ...parsed,
          sources: Array.isArray(parsed.sources) ? parsed.sources.filter((item): item is SourceDraft =>
            Boolean(item && ['greenhouse', 'lever', 'ashby', 'smartrecruiters'].includes(item.kind) &&
              typeof item.displayName === 'string' && typeof item.identifier === 'string')
          ).slice(0, 30) : []
        };
      }
    } catch { /* Invalid or unavailable local setup drafts are ignored. */ }
    if (!draft.customAccent || !/^#[0-9a-f]{6}$/i.test(draft.customAccent)) draft.customAccent = '#0D9488';
    prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!MOTION_STYLES.some((style) => style.value === draft.motionStyle)) draft.motionStyle = 'fluid';
    draft.animationsEnabled = draft.animationsEnabled && !prefersReducedMotion;
    if (!data.automaticUpdatesAvailability.supported) draft.autoUpdatesEnabled = false;
    applyTheme();
    applyInterfaceSettings();
  });

  function persist() {
    try { localStorage.setItem(storageKey, JSON.stringify(draft)); } catch { notice = 'Browser storage is unavailable; setup choices may not carry into account creation.'; }
  }

  function applyTheme() {
    const base = defaultThemePreferences();
    const theme = {
      ...base,
      mode: draft.themeMode,
      preset: draft.themePreset,
      custom: { ...base.custom, accent: draft.customAccent }
    };
    saveThemePreferences(theme, localStorage);
    applyThemePreferences(theme, window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function applyInterfaceSettings() {
    const preferences = {
      ...defaultInterfacePreferences(window.matchMedia('(prefers-reduced-motion: reduce)').matches),
      mode: draft.interfaceMode,
      animations: draft.animationsEnabled,
      motionStyle: draft.motionStyle
    };
    saveInterfacePreferences(preferences, localStorage);
    applyInterfaceMode(draft.interfaceMode);
    applyMotionPreference(draft.animationsEnabled && !prefersReducedMotion);
    applyMotionStyle(draft.motionStyle);
  }

  function addSource() {
    errorMessage = '';
    if (!sourceName.trim() || !sourceIdentifier.trim()) {
      errorMessage = 'Enter both a source name and its employer-board identifier.';
      return;
    }
    if (draft.sources.length >= 30) {
      errorMessage = 'You can add up to 30 sources here. More can be added later.';
      return;
    }
    if (draft.sources.some((item) => item.kind === sourceKind && item.identifier.toLowerCase() === sourceIdentifier.trim().toLowerCase())) {
      errorMessage = 'That source has already been added.';
      return;
    }
    draft.sources = [...draft.sources, { kind: sourceKind, displayName: sourceName.trim(), identifier: sourceIdentifier.trim() }];
    sourceName = '';
    sourceIdentifier = '';
    persist();
  }

  function removeSource(index: number) {
    draft.sources = draft.sources.filter((_, itemIndex) => itemIndex !== index);
    persist();
  }

  function next() {
    errorMessage = '';
    if (step === 2 && draft.enableLocalAi && (!draft.modelPath || !draft.runtimePath)) {
      errorMessage = 'Select both a local GGUF model and a llama-server executable, or turn local AI off for now.';
      return;
    }
    persist();
    step = Math.min(3, step + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function back() {
    errorMessage = '';
    step = Math.max(1, step - 1);
  }

  async function finish(skip = false) {
    busy = true;
    errorMessage = '';
    if (skip) {
      draft = {
        ...draft,
        themeMode: 'system',
        themePreset: 'teal',
        customAccent: '#0D9488',
        interfaceMode: 'simple',
        animationsEnabled: !prefersReducedMotion,
        motionStyle: 'fluid',
        sources: [],
        modelPath: '',
        runtimePath: '',
        enableLocalAi: false,
        autoUpdatesEnabled: false
      };
      applyTheme();
      applyInterfaceSettings();
      persist();
    } else {
      if (draft.enableLocalAi && (!draft.modelPath || !draft.runtimePath)) {
        errorMessage = 'Choose existing local model and runtime files, or disable local AI for now.';
        busy = false;
        return;
      }
      persist();
    }
    try {
      await goto('/?setup=account');
    } catch {
      errorMessage = 'Maxer could not continue to account setup.';
    } finally { busy = false; }
  }
</script>

<svelte:head>
  <title>Welcome to Maxer · First-run setup</title>
  <meta name="description" content="Optionally configure appearance, existing local AI files, and job sources before creating your local Maxer account." />
</svelte:head>

<main class="welcome content standalone">
  <PageHeader
    title="Set up your workspace"
    description="Choose your appearance, connect files you already have, and add job sources. This setup is optional; every choice can be changed later."
  >
    <svelte:fragment slot="actions">

    <Badge  tone="info">Step {step} of 3</Badge>
    <button  class="quiet-button" type="button" onclick={() => finish(true)} disabled={busy}>Skip setup</button>
    </svelte:fragment>
  </PageHeader>

  <div class="welcome-progress" role="progressbar" aria-label="First-run setup progress" aria-valuemin="1" aria-valuemax="3" aria-valuenow={step}>
    <span style={'width:' + (step / 3 * 100) + '%'}></span>
  </div>

  <nav class="steps" aria-label="Setup steps">
    {#each ['Appearance', 'Local AI', 'Job sources'] as label, index}
      <button type="button" class:active={step === index + 1} class:done={step > index + 1} onclick={() => step = index + 1}>
        <span>{#if step > index + 1}<Icon name="check" size={15} />{:else}{index + 1}{/if}</span>{label}
      </button>
    {/each}
  </nav>

  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  {#if step === 1}
    <section class="panel">
      <p class="eyebrow">01 · APPEARANCE</p>
      <h2>Choose how Maxer looks</h2>
      <div class="field-grid">
        <label>Color mode
          <select bind:value={draft.themeMode} onchange={applyTheme}>
            <option value="system">Follow system</option><option value="light">Light</option><option value="dark">Dark</option>
          </select>
        </label>
        <label>Accent palette
          <select bind:value={draft.themePreset} onchange={applyTheme}>
            {#each Object.entries(THEME_PRESETS) as [id, preset]}
              <option value={id}>{preset.name}</option>
            {/each}
            <option value="custom">Custom</option>
          </select>
        </label>
        {#if draft.themePreset === 'custom'}
          <label>Custom accent color
            <input type="color" bind:value={draft.customAccent} onchange={applyTheme} />
          </label>
        {/if}
        <label>Interface detail
          <select bind:value={draft.interfaceMode} onchange={applyInterfaceSettings}>
            <option value="simple">Simple · fewer advanced controls</option>
            <option value="advanced">Advanced · show advanced controls</option>
          </select>
        </label>
        <label>Motion style
          <select bind:value={draft.motionStyle} onchange={applyInterfaceSettings}>
            <option value="subtle">Subtle · quiet feedback</option>
            <option value="fluid">Fluid · connected transitions</option>
            <option value="expressive">Expressive · lively progress cues</option>
          </select>
        </label>
      </div>
      <label class="check"><input type="checkbox" bind:checked={draft.animationsEnabled} onchange={applyInterfaceSettings} disabled={prefersReducedMotion} /> Enable interface motion</label>
      <label class="check"><input type="checkbox" bind:checked={draft.autoUpdatesEnabled} disabled={!data.automaticUpdatesAvailability.supported} /> Enable automatic desktop updates</label>
      {#if prefersReducedMotion}<p class="fine">Your device requests reduced motion, so nonessential animation remains disabled.</p>{/if}
      <p class="fine">{data.automaticUpdatesAvailability.reason} You can change this preference later in Settings.</p>
    </section>
  {:else if step === 2}
    <section class="panel">
      <p class="eyebrow">02 · LOCAL AI</p>
      <h2>Use models and llama.cpp already on this computer</h2>
      <p class="muted">Maxer searches common model folders and PATH for existing files. It does not download a model or install another llama.cpp binary. Files are verified and checksum-pinned when you adopt them after account creation.</p>
      <label class="check"><input type="checkbox" bind:checked={draft.enableLocalAi} /> Set up local AI with files already installed</label>
      <div class="field-grid">
        <label>Existing GGUF model
          <select bind:value={draft.modelPath} disabled={!draft.enableLocalAi}>
            <option value="">Choose a discovered model</option>
            {#each data.discoveredFiles.models as model}
              <option value={model.path}>{model.filename} · {(model.sizeBytes / 1073741824).toFixed(2)} GiB</option>
            {/each}
          </select>
        </label>
        <label>Existing llama-server
          <select bind:value={draft.runtimePath} disabled={!draft.enableLocalAi}>
            <option value="">Choose a discovered executable</option>
            {#each data.discoveredFiles.runtimes as runtime}
              <option value={runtime.path}>{runtime.path}</option>
            {/each}
          </select>
        </label>
      </div>
      <label>Model path (optional manual entry)<input bind:value={draft.modelPath} disabled={!draft.enableLocalAi} maxlength="4096" placeholder="/home/user/Models/model.gguf" /></label>
      <label>llama-server path (optional manual entry)<input bind:value={draft.runtimePath} disabled={!draft.enableLocalAi} maxlength="4096" placeholder="/usr/bin/llama-server" /></label>
      {#if !data.discoveredFiles.models.length || !data.discoveredFiles.runtimes.length}
        <p class="fine">No matching files were found in the common locations. Install them yourself or leave local AI off; Maxer can scan again later from Preferences.</p>
      {/if}
      <p class="fine">Only regular GGUF files and regular executable files are accepted. Maxer never runs an executable as part of discovery.</p>
    </section>
  {:else}
    <section class="panel">
      <p class="eyebrow">03 · JOB SOURCES</p>
      <h2>Add employer boards</h2>
      <p class="muted">Add supported public job-board identifiers now. You can add custom feeds, permission-reviewed career pages, and more boards later in Sources.</p>
      <div class="field-grid">
        <label>Provider
          <select bind:value={sourceKind}>
            <option value="greenhouse">Greenhouse</option><option value="lever">Lever</option><option value="ashby">Ashby</option><option value="smartrecruiters">SmartRecruiters</option>
          </select>
        </label>
        <label>Employer name<input bind:value={sourceName} maxlength="100" placeholder="Example: Example Company" /></label>
        <label>Board identifier<input bind:value={sourceIdentifier} maxlength="80" placeholder="Company slug" /></label>
      </div>
      <button type="button" class="secondary" onclick={addSource}>Add source</button>
      {#if draft.sources.length}
        <div class="source-list">
          {#each draft.sources as source, index}
            <div><span><strong>{source.displayName}</strong><small>{source.kind} · {source.identifier}</small></span><button type="button" class="text-button" onclick={() => removeSource(index)}>Remove</button></div>
          {/each}
        </div>
      {:else}
        <p class="fine">No sources selected. You can configure them later from the Sources page.</p>
      {/if}
    </section>
  {/if}

  <footer class="actions">
    <button type="button" class="secondary" onclick={back} disabled={step === 1 || busy}>Back</button>
    {#if step < 3}
      <button type="button" class="primary" onclick={next} disabled={busy}>Continue</button>
    {:else}
      <button type="button" class="primary" onclick={() => finish(false)} disabled={busy}>{busy ? 'Saving choices…' : 'Continue to account setup'}</button>
    {/if}
    <button type="button" class="text-button" onclick={() => finish(true)} disabled={busy}>Skip all setup</button>
  </footer>
</main>

<style>
  .welcome{max-width:1080px;margin:auto;padding:2rem 1rem 4rem;display:grid;gap:1rem}
  .welcome :global(.ui-page-header){margin-bottom:0}
  .welcome :global(.ui-page-description){max-width:720px}
  .welcome-progress{height:7px;overflow:hidden;border-radius:99px;background:var(--mx-border)}
  .welcome-progress span{display:block;height:100%;border-radius:inherit;background:var(--mx-accent);transition:width var(--mx-motion-standard)}
  .intro{text-align:center;max-width:680px;margin:1rem auto}
  .intro h1{font-size:clamp(2rem,5vw,3rem);line-height:1.1;margin:.4rem 0 .8rem}
  .skip-link{display:inline-block;margin-top:.5rem;padding:0;border:0;background:transparent;color:var(--mx-accent-strong);font:inherit;font-weight:650;text-decoration:underline;cursor:pointer}
  .steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.6rem}
  .steps button{display:flex;align-items:center;gap:.6rem;padding:.8rem;border:1px solid var(--mx-border);border-radius:10px;background:var(--mx-surface);color:inherit}
  .steps button span{display:grid;place-items:center;width:1.8rem;height:1.8rem;border-radius:50%;background:var(--mx-surface-muted)}
  .steps button.active{border-color:var(--mx-accent-strong);background:var(--mx-accent-soft)}.steps button.done span{background:var(--mx-accent);color:var(--mx-accent-foreground)}
  .panel{padding:1.25rem;border:1px solid var(--mx-border);border-radius:14px;background:var(--mx-surface);display:grid;gap:1rem}
  .panel h2{margin:-.5rem 0 0}
  .field-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.85rem}
  .panel label{display:grid;gap:.4rem;font-weight:600}
  .panel input:not([type=checkbox]),.panel select{width:100%;min-width:0;padding:.7rem;border:1px solid var(--mx-border);border-radius:9px;background:var(--mx-surface);color:inherit;font:inherit}
  .panel input:disabled,.panel select:disabled{opacity:.55}
  .panel .check{display:flex;align-items:flex-start;gap:.6rem;font-weight:500}
  .check input{margin-top:.25rem}
  .fine{font-size:.84rem;color:var(--mx-muted);margin:0}
  .source-list{display:grid;gap:.5rem}
  .source-list>div{display:flex;justify-content:space-between;gap:1rem;border-top:1px solid var(--mx-border);padding:.7rem 0}
  .source-list small{display:block;color:var(--mx-muted)}
  .text-button{background:transparent;border:0;color:var(--mx-accent-strong);cursor:pointer}
  .actions{display:flex;align-items:center;gap:.7rem;justify-content:space-between;flex-wrap:wrap}
  @media(max-width:650px){.welcome :global(.ui-page-actions){width:100%}.welcome :global(.ui-page-actions button){flex:1}.steps{grid-template-columns:1fr}.field-grid{grid-template-columns:1fr}}
</style>