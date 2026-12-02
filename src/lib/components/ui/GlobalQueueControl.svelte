<script lang="ts">
  // oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
  import { invalidateAll } from '$app/navigation';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import { showToast } from '#lib/ui/toasts.js';

  interface SessionRecord {
    id: string;
    status: string;
    items?: Array<{ status: string }>;
  }

  export let sessions: SessionRecord[] = [];

  let confirmOpen = false;
  let pauseTarget = true;
  let busy = false;
  let notice = '';
  let errorMessage = '';

  $: activeSessions = sessions.filter((session) => ['queued', 'running'].includes(session.status));
  $: pausedSessions = sessions.filter((session) => session.status === 'paused');
  $: globallyPaused = activeSessions.length === 0 && pausedSessions.length > 0;
  $: targetSessions = pauseTarget ? activeSessions : pausedSessions;

  function requestToggle(): void {
    if (busy) return;
    pauseTarget = activeSessions.length > 0;
    if (!activeSessions.length && !pausedSessions.length) return;
    confirmOpen = true;
  }

  async function confirmToggle(): Promise<void> {
    const action = pauseTarget ? 'pause' : 'resume';
    const targets = [...targetSessions];
    if (!targets.length) {
      confirmOpen = false;
      return;
    }
    busy = true;
    notice = '';
    errorMessage = '';
    confirmOpen = false;
    const failures: string[] = [];
    let updated = 0;
    for (const session of targets) {
      try {
        const response = await fetch('/api/application-sessions/' + session.id, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action })
        });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error ?? 'Session could not be updated.');
        updated += 1;
      } catch (error) {
        failures.push(error instanceof Error ? error.message : 'Session could not be updated.');
      }
    }
    let refreshFailed = false;
    try {
      await invalidateAll();
    } catch {
      refreshFailed = true;
    }

    if (refreshFailed) {
      errorMessage = failures.length
        ? 'Workspace refresh failed. ' + updated + ' session(s) updated; ' + failures.length + ' could not be changed. Reload to confirm the current queue state.'
        : 'Sessions were updated, but Maxer could not refresh the workspace. Reload to confirm the queue state.';
    } else if (failures.length) {
      errorMessage = updated
        ? updated + ' session(s) updated; ' + failures.length + ' could not be changed. Review the individual session controls.'
        : failures[0] ?? 'Some application sessions could not be changed.';
    } else {
      notice = pauseTarget
        ? 'All active application sessions are paused. No new queue work will start until you resume them.'
        : 'All paused application sessions have been resumed.';
      showToast(notice, { tone: 'success' });
    }
    busy = false;
  }
</script>

<section class="global-queue-panel" aria-labelledby="global-queue-title">
  <div class="global-queue-copy">
    <p class="eyebrow">AUTOMATION CONTROL</p>
    <h2 id="global-queue-title">Application queue control</h2>
    <p class="muted">Pause or resume all active preparation sessions together. This does not submit or withdraw applications.</p>
  </div>
  <div class="global-queue-state" class:paused={globallyPaused}>
    <span class="global-queue-indicator" aria-hidden="true"></span>
    <span>{globallyPaused ? 'Queue paused' : activeSessions.length ? 'Queue active' : 'No active sessions'}</span>
    <strong>{activeSessions.length} running · {pausedSessions.length} paused</strong>
  </div>
  <button class:resume={!activeSessions.length && pausedSessions.length > 0} class="global-queue-toggle" type="button" onclick={requestToggle} disabled={busy || (!activeSessions.length && !pausedSessions.length)}>
    {busy ? 'Updating sessions…' : activeSessions.length ? 'Pause all active sessions' : pausedSessions.length ? 'Resume all paused sessions' : 'No active sessions'}
  </button>
  {#if notice}<p class="notice global-queue-message" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error global-queue-message" role="alert">{errorMessage}</p>{/if}
</section>

<Dialog bind:open={confirmOpen} title={pauseTarget ? 'Pause all active sessions?' : 'Resume all paused sessions?'} description="This applies to every matching application session in the current workspace.">
  <p>{pauseTarget
    ? 'Maxer will pause ' + activeSessions.length + ' active session(s). In-progress application preparation will stop at the session’s supported pause point.'
    : 'Maxer will resume ' + pausedSessions.length + ' paused session(s). They will continue under their existing per-employer limits and application approvals.'}</p>
  <p class="fine-print">This control does not approve, submit, retry an uncertain submission, or withdraw any employer application.</p>
  <div class="job-actions">
    <button class="primary" type="button" onclick={() => void confirmToggle()} disabled={busy}>{pauseTarget ? 'Pause all sessions' : 'Resume all sessions'}</button>
    <button class="secondary" type="button" onclick={() => confirmOpen = false}>Cancel</button>
  </div>
</Dialog>
