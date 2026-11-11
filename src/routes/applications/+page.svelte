<script lang="ts">
  import type { PageData } from './$types.js';
  export let data: PageData;

  let errorMessage = '';
  let savingId = '';
  let savingPreparationId = '';

  const preparationItems = [
    { key: 'jobDetailsVerified', label: 'Employer, job title, and location match the intended role' },
    { key: 'applicationUrlVerified', label: 'The employer application page and destination are verified' },
    { key: 'contactDetailsVerified', label: 'Name, email, phone, and other contact details are current' },
    { key: 'resumeAccuracyVerified', label: 'Resume dates, responsibilities, achievements, and claims are accurate' },
    { key: 'qualificationsVerified', label: 'Skills and qualifications are truthful and not overstated' },
    { key: 'tailoredResumeReviewed', label: 'The tailored resume has been reviewed and the correct version selected' },
    { key: 'coverLetterReviewedOrNotRequired', label: 'The cover letter is reviewed, or confirmed as not required' },
    { key: 'attachmentsPrepared', label: 'All required attachments are present and in the requested format' },
    { key: 'screeningAnswersVerified', label: 'Screening questions and eligibility answers are accurate' },
    { key: 'employerInstructionsReviewed', label: 'Employer instructions, requirements, pay, and schedule have been reviewed' }
  ] as const;

  type PreparationChecklist = Record<string, boolean>;
  let preparationInputs: Record<string, PreparationChecklist> = Object.fromEntries(
    data.applications.map((application) => [application.id, { ...application.preparationChecklist }])
  );

  function completedPreparationCount(checklist: PreparationChecklist): number {
    return preparationItems.filter((item) => checklist[item.key] === true).length;
  }

  function preparationComplete(checklist: PreparationChecklist): boolean {
    return completedPreparationCount(checklist) === preparationItems.length;
  }

  function toLocalDateTime(value: string | null): string {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  let followUpInputs: Record<string, string> = Object.fromEntries(
    data.applications.map((application) => [application.id, toLocalDateTime(application.followUpAt)])
  );
  let notesInputs: Record<string, string> = Object.fromEntries(
    data.applications.map((application) => [application.id, application.notes ?? ''])
  );

  async function updateStatus(id: string, status: string) {
    errorMessage = '';
    try {
      const response = await fetch('/api/applications/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to update this application.');
      location.reload();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Unable to update this application.';
    }
  }

  async function savePreparation(id: string) {
    errorMessage = '';
    savingPreparationId = id;
    try {
      const response = await fetch('/api/applications/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ preparationChecklist: preparationInputs[id] })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to save the preparation checklist.');
      location.reload();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Unable to save the preparation checklist.';
    } finally {
      savingPreparationId = '';
    }
  }

  async function confirmFinalReview(id: string) {
    errorMessage = '';
    savingPreparationId = id;
    try {
      const response = await fetch('/api/applications/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ finalReview: true })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to confirm the final review.');
      location.reload();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Unable to confirm the final review.';
    } finally {
      savingPreparationId = '';
    }
  }

  async function saveDetails(id: string) {
    errorMessage = '';
    savingId = id;
    try {
      const localDate = followUpInputs[id] ?? '';
      const followUpAt = localDate ? new Date(localDate).toISOString() : null;
      const notes = (notesInputs[id] ?? '').trim();
      const response = await fetch('/api/applications/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ followUpAt, notes: notes || null })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to save application details.');
      location.reload();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Unable to save application details.';
    } finally {
      savingId = '';
    }
  }
</script>

<svelte:head><title>Applications · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/">← Dashboard</a>
  <p class="eyebrow">APPLICATION TRACKER</p>
  <h1>Applications</h1>
  <p class="muted">Track progress, follow-up dates, and private notes. Maxer does not submit applications or contact employers.</p>
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  {#if data.applications.length}
    <div class="job-list">
      {#each data.applications as application (application.id)}
        <article class="job-card">
          <div class="job-main">
            <h3>{application.title}</h3>
            <p>{application.employerName} · {application.locationText ?? 'Location not disclosed'}</p>
            <p class="fine-print">Updated {new Date(application.updatedAt).toLocaleString()}{application.followUpAt ? ' · Follow up ' + new Date(application.followUpAt).toLocaleString() : ''}</p>
            <details class="application-details">
              <summary>Notes, follow-up and status history</summary>
              <div class="compact-form">
                <label for={'follow-up-' + application.id}>Follow-up date and time</label>
                <input id={'follow-up-' + application.id} type="datetime-local" bind:value={followUpInputs[application.id]} />
                <label for={'notes-' + application.id}>Private notes</label>
                <textarea id={'notes-' + application.id} bind:value={notesInputs[application.id]} maxlength="5000" rows="4" placeholder="Contacts, interview details, next steps…"></textarea>
                <button class="secondary" type="button" disabled={savingId === application.id} onclick={() => saveDetails(application.id)}>{savingId === application.id ? 'Saving…' : 'Save details'}</button>
              </div>
              <div class="application-history">
                <p class="fine-print">Status history</p>
                {#if application.history.length}
                  <ol>
                    {#each application.history as entry}
                      <li><span>{entry.fromStatus ? entry.fromStatus.replace(/_/g, ' ') : 'Created'} → {entry.toStatus.replace(/_/g, ' ')}</span><time datetime={entry.occurredAt}>{new Date(entry.occurredAt).toLocaleString()}</time></li>
                    {/each}
                  </ol>
                {:else}
                  <p class="fine-print">No status changes recorded.</p>
                {/if}
              </div>
            </details>
            <section class="application-preparation" aria-label="Application preparation checklist">
              <div class="preparation-heading">
                <h4>Preparation checklist</h4>
                <span>{completedPreparationCount(preparationInputs[application.id] ?? {})} of {preparationItems.length} complete</span>
              </div>
              <p class="fine-print">Complete and save every item before the final review. Updating the checklist clears any previous review.</p>
              <div class="preparation-list">
                {#each preparationItems as item}
                  <label class="check-option">
                    <input
                      type="checkbox"
                      bind:checked={preparationInputs[application.id]![item.key]}
                      disabled={savingPreparationId === application.id}
                      onchange={() => savePreparation(application.id)}
                    />
                    <span>{item.label}</span>
                  </label>
                {/each}
              </div>
              <div class="preparation-review">
                {#if application.finalReviewedAt}
                  <p class="fine-print" role="status">Final review confirmed {new Date(application.finalReviewedAt).toLocaleString()}.</p>
                {:else}
                  <p class="fine-print">Final review confirms that the employer, role, documents, and answers have been checked. Maxer will not submit the application.</p>
                {/if}
                <button
                  class="secondary"
                  type="button"
                  disabled={!preparationComplete(preparationInputs[application.id] ?? {}) || savingPreparationId === application.id}
                  onclick={() => confirmFinalReview(application.id)}
                >{savingPreparationId === application.id ? 'Saving…' : application.finalReviewedAt ? 'Review again' : 'Confirm final review & mark ready'}</button>
              </div>
            </section>
          </div>
          <label class="status-select">Status
            <select value={application.status} onchange={(event) => updateStatus(application.id, event.currentTarget.value)}>
              <option value="saved">Saved</option><option value="preparing">Preparing</option><option value="ready" disabled={!application.finalReviewedAt}>Ready to apply</option><option value="applied">Applied</option><option value="assessment">Assessment</option><option value="interview_requested">Interview requested</option><option value="interview_scheduled">Interview scheduled</option><option value="offer">Offer</option><option value="rejected">Rejected</option><option value="withdrawn">Withdrawn</option><option value="closed">Closed</option>
            </select>
          </label>
        </article>
      {/each}
    </div>
  {:else}
    <div class="empty-state"><h2>No applications tracked</h2><p>Use the Track action on a job to create an application record.</p><a class="text-link" href="/">Find jobs</a></div>
  {/if}
</main>
