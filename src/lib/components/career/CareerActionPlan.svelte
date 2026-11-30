<script lang="ts">
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import {
    buildCareerActionPlan,
    CAREER_INTERVIEW_QUESTIONS,
    summarizeCareerTaskRatings,
    type CareerPlanTaskId,
    type CareerPlanCareer,
    type CareerTaskRating,
    type CareerTaskRatings,
    type CareerWorkspaceSummary
  } from '#lib/career-workspace.js';

  export let career: CareerPlanCareer;
  export let workspace: CareerWorkspaceSummary | null = null;
  export let firstFreeResource: { title: string; url: string } | null = null;

  let currentWorkspace = workspace;
  let loadedCareerCode = career.onetCode;
  let completedTaskIds: CareerPlanTaskId[] = workspace?.completedTaskIds ?? [];
  let taskRatings: CareerTaskRatings = workspace?.taskRatings ?? {};
  let notes = workspace?.notes ?? '';
  let saving = false;
  let errorMessage = '';
  let removeCareerDialogOpen = false;
  let removeCareerError = '';
  let notice = '';
  let similarCareerLoading = false;
  let similarCareerError = '';
  let similarCareers: Array<{
    onetCode: string;
    soc: string;
    title: string;
    matchScore: number;
    description: string;
    reasons: string[];
    medianAnnualWage: number | null;
    growthPercent: number | null;
    aiReason?: string;
  }> = [];

  $: appealingTasks = career.tasks.filter((task) => taskRatings[task.text] === 'appealing');
  $: if (loadedCareerCode !== career.onetCode) {
    loadedCareerCode = career.onetCode;
    currentWorkspace = workspace;
    completedTaskIds = workspace?.completedTaskIds ?? [];
    taskRatings = workspace?.taskRatings ?? {};
    notes = workspace?.notes ?? '';
    similarCareers = [];
    similarCareerError = '';
  }
  $: tasks = buildCareerActionPlan(career, firstFreeResource);
  $: taskRatingSummary = summarizeCareerTaskRatings(taskRatings);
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
        body: JSON.stringify({ occupationCode: career.onetCode, taskRatings })
      });
      const payload = await response.json() as { workspace?: CareerWorkspaceSummary; error?: string };
      if (!response.ok || !payload.workspace) throw new Error(payload.error ?? 'Career could not be saved.');
      currentWorkspace = payload.workspace;
      completedTaskIds = payload.workspace.completedTaskIds;
      taskRatings = payload.workspace.taskRatings;
      notes = payload.workspace.notes;
      notice = 'Career and task reactions saved to your comparison list.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Career could not be saved.';
    } finally {
      saving = false;
    }
  }

  async function persistPlan(nextTaskIds: CareerPlanTaskId[], nextNotes: string, nextTaskRatings: CareerTaskRatings = taskRatings) {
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
          notes: nextNotes,
          taskRatings: nextTaskRatings
        })
      });
      const payload = await response.json() as { workspace?: CareerWorkspaceSummary; error?: string };
      if (!response.ok || !payload.workspace) throw new Error(payload.error ?? 'Career plan progress could not be saved.');
      currentWorkspace = payload.workspace;
      completedTaskIds = payload.workspace.completedTaskIds;
      taskRatings = payload.workspace.taskRatings;
      notes = payload.workspace.notes;
      notice = 'Career progress and task reactions saved to your Maxer workspace.';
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

  async function rateCareerTask(taskText: string, rating: CareerTaskRating) {
    if (saving || taskRatings[taskText] === rating) return;
    const next = { ...taskRatings, [taskText]: rating };
    similarCareers = [];
    similarCareerError = '';
    if (currentWorkspace) {
      await persistPlan(completedTaskIds, notes, next);
    } else {
      taskRatings = next;
      notice = 'Task reactions are ready. Save this career to keep them and compare later.';
    }
  }

  async function findSimilarCareers() {
    if (similarCareerLoading || appealingTasks.length === 0) return;
    similarCareerLoading = true;
    similarCareerError = '';
    similarCareers = [];
    try {
      const description = appealingTasks.map((task) => task.text).join(' ').slice(0, 1200);
      if (description.trim().length < 20) throw new Error('Select a longer sample responsibility to search for similar work.');
      const response = await fetch('/api/career-search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ description })
      });
      const payload = await response.json() as {
        matches?: typeof similarCareers;
        error?: string;
      };
      if (!response.ok || !payload.matches) throw new Error(payload.error ?? 'Similar careers could not be found.');
      similarCareers = payload.matches.filter((match) =>
        match.onetCode !== career.onetCode && match.soc !== career.soc
      ).slice(0, 6);
      if (!similarCareers.length) similarCareerError = 'No other occupations matched those sample responsibilities. Try rating another task as appealing.';
    } catch (error) {
      similarCareerError = error instanceof Error ? error.message : 'Similar careers could not be found.';
    } finally {
      similarCareerLoading = false;
    }
  }

  async function saveNotes() {
    if (saving || (currentWorkspace && notes === currentWorkspace.notes)) return;
    await persistPlan(completedTaskIds, notes);
  }

  async function removeCareer() {
    if (!currentWorkspace || saving) return;
    removeCareerError = '';
    saving = true;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/career-workspace/' + encodeURIComponent(career.onetCode), { method: 'DELETE' });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? 'Career could not be removed.');
      currentWorkspace = null;
      completedTaskIds = [];
      taskRatings = {};
      notes = '';
      notice = 'Career, task reactions, and saved plan were removed.';
      removeCareerDialogOpen = false;
    } catch (error) {
      removeCareerError = error instanceof Error ? error.message : 'Career could not be removed.';
      errorMessage = removeCareerError;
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
        <button type="button" class="danger-quiet" disabled={saving} onclick={() => { removeCareerError = ''; removeCareerDialogOpen = true; }}>Remove career</button>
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

  <section class="career-task-preview" aria-labelledby="career-task-preview-title">
    <div class="career-task-preview-heading">
      <div>
        <h3 id="career-task-preview-title">Would you enjoy the day-to-day work?</h3>
        <p>React to real sample responsibilities from O*NET. This is a personal preference check, not a skill test or a prediction of job satisfaction.</p>
      </div>
      <span class="career-task-reaction-summary">
        {taskRatingSummary.appealing} appealing · {taskRatingSummary.unsure} unsure · {taskRatingSummary.notForMe} not for me · {taskRatingSummary.rated}/{career.tasks.length} rated
      </span>
    </div>
    {#if career.tasks.length}
      <div class="career-task-reaction-list">
        {#each career.tasks as task, index (task.text + ':' + index)}
          <article class="career-task-reaction">
            <div class="career-task-reaction-copy">
              <span>{task.type === 'Core' ? 'Core responsibility' : 'Additional responsibility'}</span>
              <p>{task.text}</p>
            </div>
            <div class="career-task-reaction-options" role="group" aria-label={'Your reaction to: ' + task.text}>
              <button type="button" class:chosen={taskRatings[task.text] === 'appealing'} aria-pressed={taskRatings[task.text] === 'appealing'} disabled={saving} onclick={() => rateCareerTask(task.text, 'appealing')}>Appealing</button>
              <button type="button" class:chosen={taskRatings[task.text] === 'unsure'} aria-pressed={taskRatings[task.text] === 'unsure'} disabled={saving} onclick={() => rateCareerTask(task.text, 'unsure')}>Not sure</button>
              <button type="button" class:chosen={taskRatings[task.text] === 'not-for-me'} aria-pressed={taskRatings[task.text] === 'not-for-me'} disabled={saving} onclick={() => rateCareerTask(task.text, 'not-for-me')}>Not for me</button>
            </div>
          </article>
        {/each}
      </div>
      <div class="career-similar-search">
        <button type="button" class="secondary" disabled={!appealingTasks.length || similarCareerLoading} onclick={findSimilarCareers}>
          {similarCareerLoading ? 'Finding similar careers…' : 'Find careers with similar work'}
        </button>
        <span class="fine-print">Uses the tasks you marked as appealing and Maxer’s local O*NET matching. It does not change your assessment score.</span>
      </div>
      {#if similarCareerError}<p class="career-error" role="status">{similarCareerError}</p>{/if}
      {#if similarCareers.length}
        <div class="career-similar-results">
          <h4>Other occupations with overlapping tasks</h4>
          {#each similarCareers as match (match.onetCode)}
            <a href={'/career-finder/' + match.onetCode} class="career-similar-result">
              <span><strong>{match.title}</strong><small>{match.aiReason ?? match.description}</small></span>
              <span class="career-similar-result-score">{match.matchScore}% text match</span>
            </a>
          {/each}
          <p class="fine-print">These are text-overlap suggestions, not a prediction of fit, qualifications, or job satisfaction.</p>
        </div>
      {/if}
      {#if currentWorkspace}
        <p class="fine-print">Your reactions are saved with this career and appear in your comparison table.</p>
      {:else}
        <p class="fine-print">Save this career to comparison to keep your reactions across sessions.</p>
      {/if}
    {:else}
      <p class="fine-print">O*NET sample tasks are not available for this occupation yet.</p>
    {/if}
  </section>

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
  {#if errorMessage && !removeCareerDialogOpen}<p class="career-error" role="alert">{errorMessage}</p>{/if}
  <p class="fine-print">Your saved careers, checklist progress, and notes are private to your Maxer account. They are not sent to search or AI providers.</p>
</section>

<Dialog bind:open={removeCareerDialogOpen} title="Remove saved career?" description="This removes the career and its saved plan from your private comparison list.">
  <p>Saved checklist progress, task reactions, and private notes for {career.title} will be deleted. This cannot be undone.</p>
  {#if removeCareerError}<p class="career-error" role="alert">{removeCareerError}</p>{/if}
  {#snippet footer()}
    <div class="dialog-actions">
      <button type="button" class="quiet-button" onclick={() => removeCareerDialogOpen = false} disabled={saving}>Keep career</button>
      <button type="button" class="danger-button" onclick={removeCareer} disabled={saving}>{saving ? 'Removing…' : 'Remove career and progress'}</button>
    </div>
  {/snippet}
</Dialog>

<style>
  .career-action-plan { min-width: 0; overflow-wrap: anywhere; display: grid; gap: 1rem; padding: 1.25rem; border: 1px solid var(--mx-border); border-radius: 1rem; background: var(--mx-surface); }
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
  .career-task-preview { min-width: 0; display: grid; gap: .8rem; padding: 1rem; border: 1px solid var(--mx-border); border-radius: .8rem; background: var(--mx-surface-muted); }
  .career-task-preview-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .career-task-preview-heading h3 { margin: 0 0 .3rem; }
  .career-task-preview-heading p { margin: 0; color: var(--mx-muted); font-size: .85rem; }
  .career-task-reaction-summary { color: var(--mx-muted); font-size: .8rem; white-space: nowrap; }
  .career-task-reaction-list { display: grid; gap: .55rem; }
  .career-task-reaction { display: grid; gap: .65rem; padding: .8rem; border: 1px solid var(--mx-border); border-radius: .7rem; background: var(--mx-surface); }
  .career-task-reaction-copy > span { color: var(--mx-muted); font-size: .72rem; font-weight: 650; text-transform: uppercase; letter-spacing: .04em; }
  .career-task-reaction-copy p { margin: .25rem 0 0; font-size: .88rem; line-height: 1.5; }
  .career-task-reaction-options { display: flex; flex-wrap: wrap; gap: .45rem; }
  .career-task-reaction-options button { display:inline-flex; min-height:44px; align-items:center; justify-content:center; border: 1px solid var(--mx-border); border-radius: 999px; background: var(--mx-surface); color: var(--mx-text); padding: .45rem .85rem; font-size: .78rem; cursor: pointer; }
  .career-task-reaction-options button.chosen { border-color: var(--mx-accent); background: color-mix(in srgb, var(--mx-accent) 12%, var(--mx-surface)); font-weight: 700; }
  .career-task-reaction-options button:disabled { cursor: wait; opacity: .65; }
  .career-similar-search { display: flex; align-items: center; flex-wrap: wrap; gap: .7rem; }
  .career-similar-results { display: grid; gap: .6rem; }
  .career-similar-results h4 { margin: .25rem 0; }
  .career-similar-result { display: flex; align-items: flex-start; justify-content: space-between; gap: .8rem; padding: .75rem; border: 1px solid var(--mx-border); border-radius: .7rem; color: inherit; text-decoration: none; background: var(--mx-surface); }
  .career-similar-result > span:first-child { display: grid; gap: .25rem; }
  .career-similar-result small { color: var(--mx-muted); line-height: 1.45; }
  .career-similar-result-score { color: var(--mx-muted); font-size: .78rem; white-space: nowrap; }
  @media (max-width: 600px) {
    .career-task-preview-heading { flex-direction: column; }
    .career-task-reaction-summary { max-width: 100%; white-space: normal; }
    .career-task-reaction-options button { flex: 1 1 auto; }
    .career-similar-result { flex-direction: column; }
  }
  .career-plan-resource, .career-plan-notes { margin: 0; }
  .career-plan-notes { display: grid; gap: .4rem; }
  .career-plan-notes > span { font-size: .85rem; font-weight: 650; }
  .career-plan-notes textarea { width: 100%; border: 1px solid var(--mx-border); border-radius: .65rem; padding: .75rem; color: var(--mx-text); background: var(--mx-surface); resize: vertical; }
  .career-plan-notes small { color: var(--mx-muted); font-size: .78rem; }
  .career-interview-guide { padding: .9rem 1rem; border: 1px solid var(--mx-border); border-radius: .75rem; }
  .career-interview-guide summary { display:flex; min-height:44px; align-items:center; cursor: pointer; font-weight: 650; }
  .career-interview-guide ol { display: grid; gap: .5rem; padding-left: 1.25rem; margin: .8rem 0 0; color: var(--mx-muted); }
  .career-plan-notice { margin: 0; color: var(--mx-success, var(--mx-text)); font-size: .85rem; }
  @media (max-width: 600px) { .career-action-plan-heading, .career-plan-progress > div:first-child { flex-direction: column; } }
</style>
