<script lang="ts">
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';

  export let data: PageData;
  type Achievement = PageData['achievements'][number];
  type FormValues = {
    title: string;
    category: Achievement['category'];
    context: string;
    action: string;
    result: string;
    impact: string;
    skillsText: string;
    evidenceNotes: string;
    evidenceUrl: string;
    status: Achievement['status'];
  };

  const categories: Array<{ value: Achievement['category']; label: string }> = [
    { value: 'work', label: 'Work experience' },
    { value: 'project', label: 'Personal or technical project' },
    { value: 'education', label: 'Education or coursework' },
    { value: 'volunteer', label: 'Volunteer experience' },
    { value: 'community', label: 'Community involvement' },
    { value: 'personal', label: 'Personal achievement' }
  ];

  function emptyForm(): FormValues {
    return {
      title: '',
      category: 'work',
      context: '',
      action: '',
      result: '',
      impact: '',
      skillsText: '',
      evidenceNotes: '',
      evidenceUrl: '',
      status: 'draft'
    };
  }

  let records = data.achievements;
  let form = emptyForm();
  let editingId: string | null = null;
  let categoryFilter = 'all';
  let saving = false;
  let deletingId = '';
  let pendingDelete: Achievement | null = null;
  let deleteDialogOpen = false;
  let notice = '';
  let errorMessage = '';

  $: filteredRecords = records.filter((record) =>
    categoryFilter === 'all' || record.category === categoryFilter
  );

  function categoryLabel(category: string): string {
    return categories.find((item) => item.value === category)?.label ?? 'Achievement';
  }

  function formatDate(value: string): string {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
      : 'Date unavailable';
  }

  function resetForm(): void {
    form = emptyForm();
    editingId = null;
  }

  function editRecord(record: Achievement): void {
    editingId = record.id;
    form = {
      title: record.title,
      category: record.category,
      context: record.context,
      action: record.action,
      result: record.result,
      impact: record.impact,
      skillsText: record.skills.join(', '),
      evidenceNotes: record.evidenceNotes,
      evidenceUrl: record.evidenceUrl ?? '',
      status: record.status
    };
    notice = '';
    errorMessage = '';
  }

  async function saveAchievement(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (saving) return;
    saving = true;
    notice = '';
    errorMessage = '';
    const { skillsText, evidenceUrl, ...values } = form;
    const payload = {
      ...values,
      skills: skillsText.split(',').map((item) => item.trim()).filter(Boolean),
      evidenceUrl: evidenceUrl.trim() || null
    };
    try {
      const response = await fetch(editingId
        ? '/api/achievements/' + encodeURIComponent(editingId)
        : '/api/achievements', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await response.json() as { achievement?: Achievement; error?: string };
      const savedAchievement = result.achievement;
      if (!response.ok || !savedAchievement) {
        throw new Error(result.error ?? 'Achievement could not be saved.');
      }
      if (editingId) {
        records = records.map((item) => item.id === savedAchievement.id ? savedAchievement : item);
        notice = 'Achievement updated.';
      } else {
        records = [savedAchievement, ...records];
        notice = 'Achievement added to your library.';
      }
      resetForm();
    } catch (cause) {
      errorMessage = cause instanceof Error ? cause.message : 'Achievement could not be saved.';
    } finally {
      saving = false;
    }
  }

  async function deleteRecord(): Promise<void> {
    const record = pendingDelete;
    if (!record || deletingId) return;
    deletingId = record.id;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/achievements/' + encodeURIComponent(record.id), { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Achievement could not be deleted.');
      records = records.filter((item) => item.id !== record.id);
      if (editingId === record.id) resetForm();
      notice = 'Achievement deleted.';
    } catch (cause) {
      errorMessage = cause instanceof Error ? cause.message : 'Achievement could not be deleted.';
    } finally {
      deletingId = '';
      deleteDialogOpen = false;
      pendingDelete = null;
    }
  }

  async function copySummary(record: Achievement): Promise<void> {
    const lines = [
      record.title,
      'Context: ' + record.context,
      'Action: ' + record.action,
      'Result: ' + record.result,
      record.impact ? 'Impact: ' + record.impact : '',
      record.skills.length ? 'Skills: ' + record.skills.join(', ') : ''
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n\n'));
      notice = 'Achievement summary copied.';
      errorMessage = '';
    } catch {
      errorMessage = 'Clipboard access is unavailable. Select the achievement text to copy it manually.';
      notice = '';
    }
  }
</script>

<svelte:head>
  <title>Achievement Library · Maxer</title>
  <meta name="description" content="Keep reusable, evidence-backed records of work, projects, education, volunteering, and other achievements." />
</svelte:head>

<main class="content standalone achievement-library-page">
  <PageHeader
    title="Achievement Library"
    description="Capture what happened, what you personally did, and what changed. Reuse accurate examples when tailoring resumes and preparing for interviews."
  >
    <svelte:fragment slot="actions">
      <a class="secondary" href="/resumes">Resume profile</a>
      <a class="secondary" href="/progress">Progress badges</a>
    </svelte:fragment>
  </PageHeader>

  <section class="achievement-library-guidance panel">
    <div>
      <strong>Build a record you can stand behind</strong>
      <p>Include specific actions and outcomes. Use measurable results only when you can support them with a report, work sample, project history, or a clear explanation. Mark a record reviewed after checking it yourself; this is not external verification.</p>
    </div>
    <div class="achievement-library-count">
      <strong>{records.length}</strong>
      <span>saved records</span>
    </div>
  </section>

  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <section class="panel achievement-editor" aria-labelledby="achievement-editor-title">
    <div class="achievement-section-heading">
      <div>
        <p class="eyebrow">{editingId ? 'EDIT RECORD' : 'CAPTURE AN EXAMPLE'}</p>
        <h2 id="achievement-editor-title">{editingId ? 'Update achievement' : 'Add an achievement'}</h2>
        <p>Structure the details now so you do not have to reconstruct them during an application or interview.</p>
      </div>
      {#if editingId}<button class="quiet-button" type="button" onclick={resetForm}>Cancel edit</button>{/if}
    </div>
    <form onsubmit={saveAchievement}>
      <div class="achievement-field-grid">
        <label>Achievement title
          <input bind:value={form.title} maxlength="120" required placeholder="e.g. Improved a recurring team process" />
        </label>
        <label>Category
          <select bind:value={form.category}>
            {#each categories as category}
              <option value={category.value}>{category.label}</option>
            {/each}
          </select>
        </label>
      </div>
      <label>Context · What was happening?
        <textarea bind:value={form.context} rows="2" maxlength="500" required placeholder="Describe the situation, project, responsibility, or problem."></textarea>
      </label>
      <label>Action · What did you personally do?
        <textarea bind:value={form.action} rows="3" maxlength="1600" required placeholder="Explain your contribution, decisions, tools, and process. Distinguish your work from the team's work."></textarea>
      </label>
      <label>Result · What changed?
        <textarea bind:value={form.result} rows="3" maxlength="1200" required placeholder="Describe the outcome. Include what improved, shipped, resolved, or was learned."></textarea>
      </label>
      <div class="achievement-field-grid">
        <label>Measurable impact <span class="field-hint">Optional · support the number</span>
          <input bind:value={form.impact} maxlength="240" placeholder="e.g. Reduced processing time by 18%" />
        </label>
        <label>Skills demonstrated <span class="field-hint">Comma-separated</span>
          <input bind:value={form.skillsText} maxlength="720" placeholder="Planning, troubleshooting, communication" />
        </label>
      </div>
      <div class="achievement-field-grid">
        <label>Evidence link <span class="field-hint">Optional · HTTPS only</span>
          <input bind:value={form.evidenceUrl} type="url" maxlength="2048" placeholder="https://..." />
        </label>
        <label>Review status
          <select bind:value={form.status}>
            <option value="draft">Draft · needs review</option>
            <option value="reviewed">Reviewed by me</option>
          </select>
        </label>
      </div>
      <label>Evidence notes
        <textarea bind:value={form.evidenceNotes} rows="2" maxlength="1500" placeholder="Where could you substantiate this? Note a report, repository, work sample, supervisor, or other source."></textarea>
      </label>
      <div class="achievement-form-actions">
        <span class="fine-print">Saved locally in your Maxer workspace. Records are private to this owner account.</span>
        <button class="primary" type="submit" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Add to library'}</button>
      </div>
    </form>
  </section>

  <section class="achievement-records" aria-labelledby="achievement-records-title">
    <div class="achievement-section-heading">
      <div>
        <p class="eyebrow">YOUR EVIDENCE</p>
        <h2 id="achievement-records-title">Saved achievements</h2>
        <p>Use these records as source material for truthful resume bullets, STAR stories, and interview answers.</p>
      </div>
      <label class="achievement-filter">Category
        <select bind:value={categoryFilter}>
          <option value="all">All categories</option>
          {#each categories as category}
            <option value={category.value}>{category.label}</option>
          {/each}
        </select>
      </label>
    </div>
    {#if filteredRecords.length}
      <div class="achievement-record-grid">
        {#each filteredRecords as record (record.id)}
          <article class="panel achievement-record">
            <div class="achievement-record-top">
              <div>
                <span class="eyebrow">{categoryLabel(record.category)}</span>
                <h3>{record.title}</h3>
              </div>
              <Badge tone={record.status === 'reviewed' ? 'success' : 'warning'}>
                {record.status === 'reviewed' ? 'Reviewed' : 'Draft'}
              </Badge>
            </div>
            <div class="achievement-record-copy">
              <p><strong>Context</strong>{record.context}</p>
              <p><strong>Action</strong>{record.action}</p>
              <p><strong>Result</strong>{record.result}</p>
              {#if record.impact}<p><strong>Impact</strong>{record.impact}</p>{/if}
            </div>
            {#if record.skills.length}
              <div class="achievement-skills">
                {#each record.skills as skill}
                  <span>{skill}</span>
                {/each}
              </div>
            {/if}
            {#if record.evidenceNotes || record.evidenceUrl}
              <details class="achievement-evidence">
                <summary>Evidence and source notes</summary>
                {#if record.evidenceNotes}<p>{record.evidenceNotes}</p>{/if}
                {#if record.evidenceUrl}<a href={record.evidenceUrl} target="_blank" rel="noopener noreferrer">Open evidence link</a>{/if}
              </details>
            {/if}
            <div class="achievement-record-footer">
              <span>Updated {formatDate(record.updatedAt)}</span>
              <div>
                <button class="quiet-button" type="button" onclick={() => copySummary(record)}>Copy</button>
                <button class="quiet-button" type="button" onclick={() => editRecord(record)}>Edit</button>
                <button class="danger-quiet" type="button" disabled={deletingId === record.id} onclick={() => { pendingDelete = record; deleteDialogOpen = true; }}>Delete</button>
              </div>
            </div>
          </article>
        {/each}
      </div>
    {:else if records.length}
      <p class="empty-hint">No achievements match this category.</p>
    {:else}
      <div class="panel achievement-empty">
        <strong>Your library is ready for its first entry.</strong>
        <p>Start with a work responsibility, project, school assignment, volunteer activity, or problem you helped solve. Small, concrete examples are useful when they are described accurately.</p>
      </div>
    {/if}
  </section>
  <Dialog bind:open={deleteDialogOpen} title="Delete achievement?" description="This permanently removes the achievement and its saved evidence notes from your local library.">
    {#if pendingDelete}
      <p>Delete <strong>{pendingDelete.title}</strong> from your achievement library?</p>
      <div class="achievement-dialog-actions">
        <button class="danger-button" type="button" onclick={deleteRecord} disabled={deletingId === pendingDelete.id}>{deletingId ? 'Deleting…' : 'Delete achievement'}</button>
        <button class="secondary" type="button" onclick={() => { deleteDialogOpen = false; pendingDelete = null; }} disabled={Boolean(deletingId)}>Cancel</button>
      </div>
    {/if}
  </Dialog>
</main>

<style>
  .achievement-library-page { display: grid; gap: 15px; }
  .achievement-library-guidance { display: flex; align-items: center; justify-content: space-between; gap: 20px; }
  .achievement-library-guidance strong { font-size: 13px; }
  .achievement-library-guidance p { max-width: 900px; margin: 6px 0 0; color: var(--mx-muted); font-size: 11px; line-height: 1.6; }
  .achievement-library-count { display: grid; min-width: 85px; text-align: right; }
  .achievement-library-count strong { font-size: 25px; font-variant-numeric: tabular-nums; }
  .achievement-library-count span { color: var(--mx-muted); font-size: 10px; }
  .achievement-editor, .achievement-editor form, .achievement-records { display: grid; gap: 13px; }
  .achievement-section-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
  .achievement-section-heading h2 { margin: 2px 0 5px; font-size: 17px; }
  .achievement-section-heading p:not(.eyebrow) { margin: 0; color: var(--mx-muted); font-size: 11px; line-height: 1.5; }
  .achievement-field-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; }
  .achievement-field-grid label, .achievement-editor form > label { display: grid; gap: 6px; }
  .achievement-editor input, .achievement-editor select, .achievement-editor textarea, .achievement-filter select { width: 100%; }
  .field-hint { display: inline; color: var(--mx-muted); font-size: 10px; font-weight: 400; }
  .achievement-form-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 12px; border-top: 1px solid var(--mx-border); }
  .achievement-dialog-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
  .achievement-filter { display: grid; min-width: 170px; gap: 5px; font-size: 10px; }
  .achievement-record-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; }
  .achievement-record { display: grid; align-content: start; gap: 12px; min-width: 0; }
  .achievement-record-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  .achievement-record-top h3 { margin: 3px 0 0; font-size: 14px; }
  .achievement-record-copy { display: grid; gap: 8px; }
  .achievement-record-copy p { display: grid; gap: 2px; margin: 0; color: var(--mx-muted); font-size: 11px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .achievement-record-copy strong { color: var(--mx-text); font-size: 10px; }
  .achievement-skills { display: flex; flex-wrap: wrap; gap: 5px; }
  .achievement-skills span { padding: 4px 7px; border: 1px solid var(--mx-border); border-radius: 999px; color: var(--mx-muted); font-size: 9px; }
  .achievement-evidence { padding-top: 8px; border-top: 1px solid var(--mx-border); font-size: 10px; }
  .achievement-evidence summary { cursor: pointer; font-weight: 650; }
  .achievement-evidence p { color: var(--mx-muted); white-space: pre-wrap; }
  .achievement-record-footer { display: flex; align-items: center; justify-content: space-between; gap: 9px; padding-top: 8px; border-top: 1px solid var(--mx-border); color: var(--mx-muted); font-size: 9px; }
  .achievement-record-footer > div { display: flex; align-items: center; gap: 3px; }
  .achievement-empty { padding: 22px; }
  .achievement-empty strong { font-size: 13px; }
  .achievement-empty p { max-width: 650px; margin: 6px 0 0; color: var(--mx-muted); font-size: 11px; line-height: 1.6; }
  @media (max-width: 760px) {
    .achievement-record-grid { grid-template-columns: minmax(0,1fr); }
  }
  @media (max-width: 600px) {
    .achievement-library-guidance, .achievement-form-actions { align-items: stretch; flex-direction: column; }
    .achievement-library-count { text-align: left; }
    .achievement-field-grid { grid-template-columns: minmax(0,1fr); }
  }
</style>
