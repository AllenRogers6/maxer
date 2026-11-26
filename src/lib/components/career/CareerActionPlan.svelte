<script lang="ts">
  import {
    buildCareerActionPlan,
    CAREER_INTERVIEW_QUESTIONS,
    type CareerPlanTaskId,
    type CareerPlanCareer,
    type CareerWorkspaceSummary
  } from '#lib/career-workspace.js';

  export let career: CareerPlanCareer;
  export let workspace: CareerWorkspaceSummary | null = null;
  export let firstFreeResource: { title: string; url: string } | null = null;

  let currentWorkspace = workspace;
  let loadedCareerCode = career.onetCode;
  let completedTaskIds: CareerPlanTaskId[] = workspace?.completedTaskIds ?? [];
  let notes = workspace?.notes ?? '';
  let saving = false;
  let errorMessage = '';
  let notice = '';

  $: if (loadedCareerCode !== career.onetCode) {
    loadedCareerCode = career.onetCode;
    currentWorkspace = workspace;
    completedTaskIds = workspace?.completedTaskIds ?? [];
    notes = workspace?.notes ?? '';
  }
  $: tasks = buildCareerActionPlan(career, firstFreeResource);
  $: completedCount = tasks.filter((task) => completedTaskIds.includes(task.id)).length;
  $: progressPercent = Math.round((completedCount / tasks.length) * 100);

  async function saveCareer() {
    if (saving || currentWorkspace) return;
    saving = true;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/career-workspace', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ occupationCode: career.onetCode })
      });
      const payload = await response.json() as { workspace?: CareerWorkspaceSummary; error?: string };
      if (!response.ok || !payload.workspace) throw new Error(payload.error ?? 'Career could not be saved.');
      currentWorkspace = payload.workspace;
      completedTaskIds = payload.workspace.completedTaskIds;
      notes = payload.workspace.notes;
      notice = 'Career saved to your comparison list.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Career could not be saved.';
    } finally {
      saving = false;
    }
  }

  async function persistPlan(nextTaskIds: CareerPlanTaskId[], nextNotes: string) {
    if (saving) return;
    saving = true;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/career-workspace', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          occupationCode: career.onetCode,
          completedTaskIds: nextTaskIds,
          notes: nextNotes
        })
      });
      const payload = await response.json() as { workspace?: CareerWorkspaceSummary; error?: string };
      if (!response.ok || !payload.workspace) throw new Error(payload.error ?? 'Career plan progress could not be saved.');
      currentWorkspace = payload.workspace;
      completedTaskIds = payload.workspace.completedTaskIds;
      notes = payload.workspace.notes;
      notice = 'Progress saved to your Maxer workspace.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Career plan progress could not be saved.';
    } finally {
      saving = false;
    }
  }

  async function toggleTask(taskId: CareerPlanTaskId, checked: boolean) {
    if (saving) return;
    const next = checked
      ? [...new Set([...completedTaskIds, taskId])]
      : completedTaskIds.filter((item) => item !== taskId);
    await persistPlan(next, notes);
  }

  async function saveNotes() {
    if (saving || (currentWorkspace && notes === currentWorkspace.notes)) return;
    await persistPlan(completedTaskIds, notes);
  }

  async function removeCareer() {
    if (!currentWorkspace || saving) return;
    if (!window.confirm('Remove this career from your comparison list and delete its saved plan progress and notes?')) return;
    saving = true;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/career-workspace/' + encodeURIComponent(career.onetCode), { method: 'DELETE' });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? 'Career could not be removed.');
      currentWorkspace = null;
      completedTaskIds = [];
      notes = '';
      notice = 'Career and its saved plan were removed.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Career could not be removed.';
    } finally {
      saving = false;
    }
  }
</script>

<section class="career-action-plan" aria-labelledby="career-action-plan-title">
  <div class="career-action-plan-heading">
    <div>
      <span class="eyebrow">YOUR NEXT STEPS</span>
      <h2 id="career-action-plan-title">Career action plan</h2>
      <p>Turn your research into a practical plan. Check off each step as you complete it.</p>
    </div>
    <div class="career-action-plan-actions">
      {#if currentWorkspace}
        <span class="career-plan-saved">Saved for comparison</span>
        <button type="button" class="danger-quiet" disabled={saving} onclick={removeCareer}>Remove career</button>
      {:else}
        <button type="button" class="secondary" disabled={saving} onclick={saveCareer}>Save career to compare</button>
      {/if}
    </div>
  </div>

  <div class="career-plan-progress">
    <div><strong>{completedCount} of {tasks.length} steps complete</strong><span>{progressPercent}%</span></div>
    <div class="career-plan-progress-track" role="progressbar" aria-label="Career plan progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progressPercent}>
      <span style={'width:' + progressPercent + '%'}></span>
    </div>
  </div>

  <div class="career-plan-task-list">
    {#each tasks as task, index (task.id)}
      <label class:completed={completedTaskIds.includes(task.id)} class="career-plan-task">
        <input
          type="checkbox"
          checked={completedTaskIds.includes(task.id)}
          disabled={saving}
          onchange={(event) => toggleTask(task.id, event.currentTarget.checked)}
        />
        <span class="career-plan-task-number">{index + 1}</span>
        <span class="career-plan-task-copy">
          <strong>{task.title}</strong>
          <small>{task.description}</small>
        </span>
      </label>
    {/each}
  </div>

  {#if firstFreeResource}
    <p class="career-plan-resource">Suggested first free resource: <a href={firstFreeResource.url} target="_blank" rel="noopener noreferrer">{firstFreeResource.title}</a></p>
  {/if}

  <label class="career-plan-notes">
    <span>Private career research notes</span>
    <textarea bind:value={notes} maxlength="2000" rows="3" disabled={saving} placeholder="Record questions, people to contact, local programs, costs, or what you learn from a job shadow." onblur={saveNotes}></textarea>
    <small>{notes.length}/2,000 characters · Saved to this Maxer workspace when you leave the field</small>
  </label>

  <details class="career-interview-guide">
    <summary>Questions to ask someone in this career</summary>
    <ol>
      {#each CAREER_INTERVIEW_QUESTIONS as question (question)}
        <li>{question}</li>
      {/each}
    </ol>
  </details>

  {#if notice}<p class="career-plan-notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="career-error" role="alert">{errorMessage}</p>{/if}
  <p class="fine-print">Your saved careers, checklist progress, and notes are private to your Maxer account. They are not sent to search or AI providers.</p>
</section>

<style>
  .career-action-plan { display: grid; gap: 1rem; padding: 1.25rem; border: 1px solid var(--mx-border); border-radius: 1rem; background: var(--mx-surface); }
  .career-action-plan-heading, .career-plan-progress > div:first-child { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .career-action-plan-heading h2 { margin: .35rem 0; }
  .career-action-plan-heading p { margin: 0; color: var(--mx-muted); }
  .career-action-plan-actions { display: flex; align-items: center; gap: .7rem; flex-wrap: wrap; }
  .career-plan-saved { color: var(--mx-success, var(--mx-text)); font-size: .85rem; font-weight: 650; }
  .career-plan-progress { display: grid; gap: .55rem; }
  .career-plan-progress > div:first-child { color: var(--mx-muted); font-size: .85rem; }
  .career-plan-progress > div:first-child strong { color: var(--mx-text); }
  .career-plan-progress-track { height: .55rem; overflow: hidden; border-radius: 999px; background: var(--mx-surface-muted); }
  .career-plan-progress-track span { display: block; height: 100%; border-radius: inherit; background: var(--mx-accent); transition: width .2s ease; }
  .career-plan-task-list { display: grid; gap: .6rem; }
  .career-plan-task { display: grid; grid-template-columns: auto 1.8rem minmax(0,1fr); align-items: start; gap: .75rem; padding: .85rem; border: 1px solid var(--mx-border); border-radius: .75rem; cursor: pointer; }
  .career-plan-task input { width: 1.1rem; height: 1.1rem; margin: .2rem 0 0; accent-color: var(--mx-accent); }
  .career-plan-task-number { display: grid; width: 1.65rem; height: 1.65rem; place-items: center; border-radius: 50%; background: var(--mx-surface-muted); color: var(--mx-muted); font-size: .8rem; font-weight: 700; }
  .career-plan-task-copy { display: grid; gap: .25rem; }
  .career-plan-task-copy small { color: var(--mx-muted); line-height: 1.5; }
  .career-plan-task.completed .career-plan-task-copy strong { color: var(--mx-muted); text-decoration: line-through; }
  .career-plan-resource, .career-plan-notes { margin: 0; }
  .career-plan-notes { display: grid; gap: .4rem; }
  .career-plan-notes > span { font-size: .85rem; font-weight: 650; }
  .career-plan-notes textarea { width: 100%; border: 1px solid var(--mx-border); border-radius: .65rem; padding: .75rem; color: var(--mx-text); background: var(--mx-surface); resize: vertical; }
  .career-plan-notes small { color: var(--mx-muted); font-size: .78rem; }
  .career-interview-guide { padding: .9rem 1rem; border: 1px solid var(--mx-border); border-radius: .75rem; }
  .career-interview-guide summary { cursor: pointer; font-weight: 650; }
  .career-interview-guide ol { display: grid; gap: .5rem; padding-left: 1.25rem; margin: .8rem 0 0; color: var(--mx-muted); }
  .career-plan-notice { margin: 0; color: var(--mx-success, var(--mx-text)); font-size: .85rem; }
  @media (max-width: 600px) { .career-action-plan-heading, .career-plan-progress > div:first-child { flex-direction: column; } }
</style>
