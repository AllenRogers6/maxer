<script lang="ts">
  import type { PageData } from './$types.js';
  export let data: PageData;
  let errorMessage = '';

  async function updateStatus(id: string, status: string) {
    errorMessage = '';
    const response = await fetch('/api/applications/' + id, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status })
    });
    if (response.ok) location.reload();
    else errorMessage = 'Unable to update this application.';
  }
</script>

<svelte:head><title>Applications · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/">← Dashboard</a>
  <p class="eyebrow">APPLICATION TRACKER</p>
  <h1>Applications</h1>
  <p class="muted">Track status changes. Maxer does not submit applications or contact employers.</p>
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  {#if data.applications.length}
    <div class="job-list">
      {#each data.applications as application (application.id)}
        <article class="job-card">
          <div class="job-main"><h3>{application.title}</h3><p>{application.employerName} · {application.locationText ?? 'Location not disclosed'}</p><p class="fine-print">Updated {new Date(application.updatedAt).toLocaleString()}{application.followUpAt ? ' · Follow up ' + new Date(application.followUpAt).toLocaleDateString() : ''}</p></div>
          <label class="status-select">Status
            <select value={application.status} onchange={(event) => updateStatus(application.id, event.currentTarget.value)}>
              <option value="saved">Saved</option><option value="preparing">Preparing</option><option value="ready">Ready to apply</option><option value="applied">Applied</option><option value="assessment">Assessment</option><option value="interview_requested">Interview requested</option><option value="interview_scheduled">Interview scheduled</option><option value="offer">Offer</option><option value="rejected">Rejected</option><option value="withdrawn">Withdrawn</option><option value="closed">Closed</option>
            </select>
          </label>
        </article>
      {/each}
    </div>
  {:else}
    <div class="empty-state"><h2>No applications tracked</h2><p>Use the Track action on a job to create an application record.</p><a class="text-link" href="/">Find jobs</a></div>
  {/if}
</main>
