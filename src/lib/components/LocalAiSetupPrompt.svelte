<script lang="ts">
  // oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
  import { onDestroy, onMount } from 'svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';

  export let setupPending = false;

  type Overview = {
    settings: { setupCompletedAt: string | null };
    hardware: {
      cpuModel: string;
      cpuThreads: number;
      totalMemoryBytes: number;
      availableMemoryBytes: number;
      cpuPhysicalCores?: number;
      storage: { path: string; totalBytes: number | null; availableBytes: number | null };
      gpu: Array<{ name: string; backend: string; memoryBytes: number | null; memoryFreeBytes?: number | null; memoryKind?: string; driverVersion?: string | null }>;
    };
    recommendation: {
      id: string;
      name: string;
      description: string;
      sizeBytes: number;
      minimumMemoryBytes: number;
      estimatedRuntimeMemoryBytes: number;
      license: string;
    };
    recommendationDiskEnough: boolean | null;
    recommendationDiskRequiredBytes: number;
    install: { status: string; message: string; downloadedBytes: number; totalBytes: number | null; error: string | null } | null;
  };

  let open = setupPending;
  let previousSetupPending = setupPending;
  let overview: Overview | null = null;
  let errorMessage = '';
  let loading = true;
  let saving = false;
  let pollTimer: number | undefined;
  let refreshInFlight: Promise<void> | null = null;

  $: if (setupPending !== previousSetupPending) {
    previousSetupPending = setupPending;
    if (setupPending) {
      open = true;
      loading = true;
      void refresh(true);
    }
  }

  function stopInstallPolling() {
    if (pollTimer !== undefined) window.clearInterval(pollTimer);
    pollTimer = undefined;
  }

  function startInstallPolling() {
    if (pollTimer || document.visibilityState !== 'visible') return;
    pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 1500);
  }

  onMount(() => {
    const syncVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (setupPending) void refresh(true);
        if (overview?.install?.status === 'running') startInstallPolling();
      } else {
        stopInstallPolling();
      }
    };
    document.addEventListener('visibilitychange', syncVisibility);
    syncVisibility();
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      stopInstallPolling();
    };
  });

  onDestroy(stopInstallPolling);

  function formatBytes(value: number | null | undefined): string {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 'Unknown';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = value;
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
    return size.toFixed(unit === 0 ? 0 : 1) + ' ' + units[unit];
  }

  function refresh(forceHardware = false): Promise<void> {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
      try {
        const response = await fetch('/api/local-ai' + (forceHardware ? '?refreshHardware=1' : ''));
        const result = await response.json() as { overview?: Overview; error?: string };
        if (!response.ok || !result.overview) throw new Error(result.error ?? 'Hardware information is unavailable.');
        overview = result.overview;
        if (overview.install?.status !== 'running') stopInstallPolling();
        else startInstallPolling();
      } catch (error) {
        errorMessage = error instanceof Error ? error.message : 'Hardware information is unavailable.';
      } finally {
        loading = false;
      }
    })().finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }

  async function installRecommended() {
    if (!overview || saving) return;
    saving = true;
    errorMessage = '';
    try {
      const response = await fetch('/api/local-ai/install', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'recommended', modelId: overview.recommendation.id })
      });
      const result = await response.json() as { install?: Overview['install']; error?: string };
      if (!response.ok || !result.install) throw new Error(result.error ?? 'Local AI installation could not start.');
      overview = { ...overview, install: result.install };
      startInstallPolling();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Local AI installation could not start.';
    } finally {
      saving = false;
    }
  }

  async function finishSetup() {
    if (overview?.install?.status === 'running' || saving) { open = true; return; }
    saving = true;
    try {
      const response = await fetch('/api/local-ai/setup', { method: 'POST' });
      if (!response.ok) throw new Error('The setup choice could not be saved.');
      open = false;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'The setup choice could not be saved.';
    } finally {
      saving = false;
    }
  }

  $: install = overview?.install ?? null;
  $: progress = install?.totalBytes && install.totalBytes > 0
    ? Math.min(100, Math.round(install.downloadedBytes / install.totalBytes * 100))
    : 0;
</script>

<Dialog bind:open title="Set up private, on-device AI" description="Maxer can install a local writing model for resume tailoring and cover letters. Nothing is downloaded until you choose Install." closeOnBackdrop={false} onclose={() => void finishSetup()}>
  {#if loading}
    <p class="muted">Detecting your CPU, memory, and available graphics hardware…</p>
  {:else if overview}
    <section class="setup-hardware">
      <h3>Detected hardware</h3>
      <p><strong>CPU:</strong> {overview.hardware.cpuModel} · {overview.hardware.cpuPhysicalCores ?? 'Unknown'} cores · {overview.hardware.cpuThreads} threads</p>
      <p><strong>Memory:</strong> {formatBytes(overview.hardware.totalMemoryBytes)} total · {formatBytes(overview.hardware.availableMemoryBytes)} currently available</p>
      <p><strong>GPU:</strong> {overview.hardware.gpu.length ? overview.hardware.gpu.map((item) => item.name + ' (' + item.backend + ', ' + formatBytes(item.memoryBytes) + (item.memoryKind === 'shared' ? ' shared' : item.memoryKind === 'unified' ? ' unified' : item.memoryKind === 'dedicated' ? ' dedicated' : '') + (item.memoryFreeBytes !== undefined && item.memoryFreeBytes !== null ? ', ' + formatBytes(item.memoryFreeBytes) + ' free' : '') + (item.driverVersion ? ', driver ' + item.driverVersion : '') + ')').join(', ') : 'No supported accelerator detected; CPU inference will be used.'}</p>
      <p><strong>Model storage:</strong> {formatBytes(overview.hardware.storage.availableBytes)} free of {formatBytes(overview.hardware.storage.totalBytes)}</p>
      <p class="fine-print"><strong>Storage directory:</strong> <code>{overview.hardware.storage.path}</code></p>
    </section>
    <section class="setup-recommendation">
      <p class="eyebrow">HARDWARE-BASED RECOMMENDATION</p>
      <h3>{overview.recommendation.name}</h3>
      <p>{overview.recommendation.description}</p>
      <p class="fine-print">Model download: approximately {formatBytes(overview.recommendation.sizeBytes)} · Estimated runtime memory: {formatBytes(overview.recommendation.estimatedRuntimeMemoryBytes)} · Model license: {overview.recommendation.license}. The model is stored in Maxer's private data directory.</p>
      {#if overview.recommendationDiskEnough === false}
        <p class="error" role="alert">Not enough free disk space. Need approximately {formatBytes(overview.recommendationDiskRequiredBytes)} free; {formatBytes(overview.hardware.storage.availableBytes)} is available. Free disk space or change the Maxer data directory in your environment before installing.</p>
      {:else if overview.recommendationDiskEnough === true}
        <p class="fine-print">Available disk space is sufficient. Maxer will recheck immediately before downloading.</p>
      {:else}
        <p class="fine-print">Free disk space could not be verified. The installer will refuse to proceed until storage can be measured.</p>
      {/if}
    </section>
    {#if install?.status === 'running'}
      <section aria-live="polite">
        <p><strong>Installing local AI</strong></p>
        <p class="fine-print">{install.message}</p>
        <progress value={progress} max="100"></progress>
        {#if install.totalBytes}<p class="fine-print">{formatBytes(install.downloadedBytes)} of {formatBytes(install.totalBytes)} · {progress}%</p>{/if}
      </section>
    {:else if install?.status === 'completed'}
      <p class="notice" role="status">Local AI is installed and enabled. It will run only when a task needs it.</p>
    {:else if install?.status === 'failed'}
      <p class="error" role="alert">{install.error ?? install.message}</p>
    {/if}
  {/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  <div class="job-actions">
    {#if install?.status === 'completed'}
      <button class="primary" type="button" onclick={() => location.reload()}>Finish setup</button>
    {:else if install?.status !== 'running'}
      <button class="primary" type="button" onclick={installRecommended} disabled={saving || loading || !overview || overview.recommendationDiskEnough !== true}>Install recommended setup</button>
      <button class="secondary" type="button" onclick={finishSetup} disabled={saving}>Not now</button>
    {/if}
  </div>
  <p class="fine-print">You can change the model, performance and memory limits, custom model path, and optional local search connection in Settings at any time. You can also disable or remove local AI later.</p>
</Dialog>

<style>
  .setup-hardware,.setup-recommendation { display:grid; gap:0.4rem; padding:1rem; border:1px solid var(--mx-border); border-radius:12px; margin-bottom:1rem; }
  .setup-hardware h3,.setup-recommendation h3 { margin:0; }
  .setup-hardware p,.setup-recommendation p { margin:0; overflow-wrap:anywhere; }
  progress { width:100%; height:0.65rem; accent-color:var(--mx-accent); }
</style>
