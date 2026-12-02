<script lang="ts">
  // oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
  import { invalidateAll } from '$app/navigation';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import { showToast } from '#lib/ui/toasts.js';

  interface ApplicationRecord {
    id: string;
    title: string;
    employerName: string;
    status: string;
  }

  export let applications: ApplicationRecord[] = [];

  const statuses = [
    { value: 'saved', label: 'Saved' },
    { value: 'preparing', label: 'Preparing' },
    { value: 'applied', label: 'Applied' },
    { value: 'assessment', label: 'Assessment' },
    { value: 'interview_requested', label: 'Interview requested' },
    { value: 'interview_scheduled', label: 'Interview scheduled' },
    { value: 'offer', label: 'Offer' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'withdrawn', label: 'Withdrawn' },
    { value: 'closed', label: 'Closed' }
  ];

  let managerOpen = false;
  let confirmOpen = false;
  let selectedIds = new Set<string>();
  let targetStatus = 'saved';
  let busy = false;
  let notice = '';
  let errorMessage = '';

  $: selectedCount = selectedIds.size;
  $: allSelected = applications.length > 0 && applications.every((application) => selectedIds.has(application.id));

  function toggle(id: string, checked: boolean): void {
    const next = new Set(selectedIds);
    if (checked) next.add(id);
    else next.delete(id);
    selectedIds = next;
  }

  function toggleAll(checked: boolean): void {
    selectedIds = checked ? new Set(applications.map((application) => application.id)) : new Set();
  }

  function reviewBulkChange(): void {
    if (!selectedCount || busy) return;
    confirmOpen = true;
  }

  async function applyBulkChange(): Promise<void> {
    if (!selectedCount || busy) return;
    busy = true;
    confirmOpen = false;
    notice = '';
    errorMessage = '';
    const failures: string[] = [];
    const changes: Array<{ id: string; previousStatus: string }> = [];
    let updated = 0;
    for (const id of selectedIds) {
      try {
        const response = await fetch('/api/applications/' + id, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ status: targetStatus })
        });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error ?? 'Application status could not be updated.');
        const previous = applications.find((application) => application.id === id)?.status;
        if (previous && previous !== targetStatus) changes.push({ id, previousStatus: previous });
        updated += 1;
      } catch (error) {
        failures.push(error instanceof Error ? error.message : 'Application status could not be updated.');
      }
    }
    await invalidateAll();
    selectedIds = new Set();
    managerOpen = false;
    if (failures.length) {
      errorMessage = updated
        ? updated + ' application(s) updated; ' + failures.length + ' failed. Review the affected applications and retry individually.'
        : failures[0] ?? 'Some applications could not be updated.';
    } else {
      notice = updated + ' application status(es) updated. Employer websites were not changed.';
      if (changes.length) {
        showToast(notice, {
          tone: 'success',
          actionLabel: 'Undo',
          durationMs: 10000,
          onAction: async () => {
            const undoFailures: string[] = [];
            for (const change of changes) {
              try {
                const response = await fetch('/api/applications/' + change.id, {
                  method: 'PATCH',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ status: change.previousStatus })
                });
                const result = await response.json() as { error?: string };
                if (!response.ok) throw new Error(result.error ?? 'Application status could not be restored.');
              } catch (error) {
                undoFailures.push(error instanceof Error ? error.message : 'Application status could not be restored.');
              }
            }
            await invalidateAll();
            if (undoFailures.length) throw new Error(undoFailures.length + ' application(s) could not be restored.');
            showToast('Bulk status update undone.', { tone: 'success' });
          }
        });
      }
    }
    busy = false;
  }
</script>

<section class="bulk-applications panel" aria-label="Bulk application actions">
  <div class="bulk-applications-copy">
    <div><p class="eyebrow">POWER TOOLS</p><h2>Bulk update</h2></div>
    <p class="muted">Select several tracker records and update their Maxer stage together. This never submits or withdraws employer applications.</p>
  </div>
  <button class="secondary" type="button" onclick={() => managerOpen = !managerOpen} aria-expanded={managerOpen}>
    {managerOpen ? 'Close selection' : 'Select applications'}
  </button>
  {#if notice}<p class="notice bulk-applications-message" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error bulk-applications-message" role="alert">{errorMessage}</p>{/if}
  {#if managerOpen}
    <div class="bulk-applications-editor">
      <label class="check-option">
        <input type="checkbox" checked={allSelected} onchange={(event) => toggleAll(event.currentTarget.checked)} />
        <span>Select all {applications.length} applications</span>
      </label>
      <div class="bulk-applications-list">
        {#each applications as application (application.id)}
          <label class="bulk-application-option">
            <input type="checkbox" checked={selectedIds.has(application.id)} onchange={(event) => toggle(application.id, event.currentTarget.checked)} />
            <span><strong>{application.title}</strong><small>{application.employerName} · {application.status.replace(/_/g, ' ')}</small></span>
          </label>
        {/each}
      </div>
      <div class="bulk-applications-actions">
        <label>Set selected stage
          <select bind:value={targetStatus}>
            {#each statuses as status}<option value={status.value}>{status.label}</option>{/each}
          </select>
        </label>
        <button class="primary" type="button" onclick={reviewBulkChange} disabled={!selectedCount || busy}>Review {selectedCount} change(s)</button>
      </div>
    </div>
  {/if}
</section>

<Dialog bind:open={confirmOpen} title="Confirm bulk stage update?" description="This action changes Maxer tracking stages only.">
  <p>Update {selectedCount} selected application(s) to <strong>{statuses.find((status) => status.value === targetStatus)?.label ?? targetStatus}</strong>?</p>
  <p class="fine-print">This will not interact with employer websites, submit an application, withdraw an application, or change screening answers.</p>
  <div class="job-actions">
    <button class="primary" type="button" onclick={() => void applyBulkChange()} disabled={busy}>Update selected applications</button>
    <button class="secondary" type="button" onclick={() => confirmOpen = false}>Go back</button>
  </div>
</Dialog>
