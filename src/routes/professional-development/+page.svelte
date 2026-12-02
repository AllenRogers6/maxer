<script lang="ts">
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';

  export let data: PageData;

  $: scheduledLearning = data.comingUp.items
    .filter((item) => item.kind === 'learning_task' && !item.completed)
    .toSorted((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt))
    .slice(0, 5);
  $: nextItems = data.comingUp.items
    .filter((item) => !item.completed)
    .toSorted((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt))
    .slice(0, 5);

  function dateLabel(value: string): string {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? date.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      : 'Date unavailable';
  }

  function careerPercent(completed: number): number {
    return Math.min(100, Math.round(completed / data.careerTaskCount * 100));
  }
</script>

<svelte:head>
  <title>Professional Development · Maxer</title>
  <meta name="description" content="Connect career goals, learning milestones, achievement evidence, and interview preparation in one professional development workspace." />
</svelte:head>

<main class="content standalone development-page">
  <PageHeader
    title="Professional Development"
    description="Turn career ideas into scheduled practice, keep evidence of what you can do, and review progress across your job search."
  >
    <svelte:fragment slot="actions">
      <a class="secondary" href="/career-finder">Explore careers</a>
      <a class="secondary" href="/coming-up">Open planner</a>
    </svelte:fragment>
  </PageHeader>

  <section class="development-metrics" aria-label="Professional development summary">
    <article class="panel"><span>Career paths saved</span><strong>{data.careers.length}</strong><small>Private comparison plans</small></article>
    <article class="panel"><span>Plan steps completed</span><strong>{data.completedCareerSteps}</strong><small>Across saved career paths</small></article>
    <article class="panel"><span>Achievement records</span><strong>{data.achievementCount}</strong><small>{data.reviewedAchievementCount} reviewed by you</small></article>
    <article class="panel"><span>Next 7 days</span><strong>{data.comingUp.summary.nextSevenDays}</strong><small>Scheduled development and job-search items</small></article>
  </section>

  <section class="development-grid">
    <div class="development-main">
      <section class="panel development-section" aria-labelledby="development-careers-title">
        <div class="development-section-heading">
          <div>
            <p class="eyebrow">CAREER DIRECTION</p>
            <h2 id="development-careers-title">Saved career plans</h2>
            <p>Each career plan tracks requirements, real-world fit, learning, practice, evidence, costs, and an entry route.</p>
          </div>
          <a class="text-link" href="/career-finder">Find a career</a>
        </div>
        {#if data.careers.length}
          <div class="development-career-list">
            {#each data.careers as career (career.occupationCode)}
              {@const completed = career.completedTaskIds.length}
              {@const percent = careerPercent(completed)}
              <article class="development-career">
                <div class="development-career-top">
                  <div>
                    <h3><a href={'/career-finder/' + encodeURIComponent(career.occupationCode)}>{career.career.title}</a></h3>
                    <p>{career.career.typicalEducation ?? 'Entry requirements not listed'}{career.career.jobZone ? ' · Job Zone ' + career.career.jobZone : ''}</p>
                  </div>
                  <Badge>{percent}% complete</Badge>
                </div>
                <div class="development-progress-track" role="progressbar" aria-label={career.career.title + ' plan progress'} aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent}>
                  <span style={'width:' + percent + '%'}></span>
                </div>
                <div class="development-career-footer">
                  <span>{completed} of {data.careerTaskCount} development steps complete</span>
                  <a href={'/career-finder/' + encodeURIComponent(career.occupationCode)}>Continue plan</a>
                </div>
                {#if career.notes}<p class="development-career-notes">{career.notes}</p>{/if}
              </article>
            {/each}
          </div>
        {:else}
          <div class="development-empty">
            <strong>No career plans saved yet.</strong>
            <p>Use Find My Career to compare occupations and save the paths you want to investigate. Each saved path gets a practical action plan.</p>
            <a class="secondary" href="/career-finder">Start career discovery</a>
          </div>
        {/if}
      </section>

      <section class="panel development-section" aria-labelledby="development-next-steps-title">
        <div class="development-section-heading">
          <div>
            <p class="eyebrow">DEVELOPMENT MILESTONES</p>
            <h2 id="development-next-steps-title">Career steps to schedule</h2>
            <p>Unscheduled actions from your saved career plans. Add realistic dates so learning and practice become part of your calendar.</p>
          </div>
          <a class="text-link" href="/coming-up">Manage schedule</a>
        </div>
        {#if data.comingUp.unscheduledCareerTasks.length}
          <div class="development-task-list">
            {#each data.comingUp.unscheduledCareerTasks.slice(0, 7) as task (task.key)}
              <article class="development-task">
                <div>
                  <strong>{task.title}</strong>
                  <span>{task.careerTitle}</span>
                  <p>{task.description}</p>
                </div>
                <a class="secondary" href="/coming-up#career-tasks-heading">Schedule</a>
              </article>
            {/each}
          </div>
        {:else}
          <p class="empty-hint">No unscheduled career-plan steps. Save a career or review your existing schedule.</p>
        {/if}
      </section>
    </div>

    <aside class="development-side">
      <section class="panel development-section" aria-labelledby="development-learning-title">
        <div class="development-section-heading">
          <div>
            <p class="eyebrow">LEARNING IN MOTION</p>
            <h2 id="development-learning-title">Scheduled learning</h2>
          </div>
          <a class="text-link" href="/coming-up">View all</a>
        </div>
        {#if scheduledLearning.length}
          <ol class="development-upcoming-list">
            {#each scheduledLearning as item (item.id)}
              <li>
                <div><strong>{item.title}</strong><span>{item.description || item.source}</span></div>
                <time>{dateLabel(item.startsAt)}</time>
              </li>
            {/each}
          </ol>
        {:else}
          <p class="empty-hint">Learning tasks appear here after you schedule a step from a career plan.</p>
        {/if}
      </section>

      <section class="panel development-section" aria-labelledby="development-evidence-title">
        <p class="eyebrow">YOUR PROFESSIONAL EVIDENCE</p>
        <h2 id="development-evidence-title">Achievement library</h2>
        <p>Keep concrete examples from work, school, personal projects, and volunteering. Reuse them when creating resumes and preparing interview answers.</p>
        <div class="development-evidence-count">
          <strong>{data.achievementCount}</strong>
          <span>records saved</span>
        </div>
        <a class="secondary" href="/achievements">Open achievement library</a>
      </section>

      <section class="panel development-section" aria-labelledby="development-interview-title">
        <p class="eyebrow">APPLICATION READINESS</p>
        <h2 id="development-interview-title">Prepare for the next opportunity</h2>
        <p>Build role-specific answers, STAR examples, interviewer questions, and a post-interview debrief from each application.</p>
        <a class="secondary" href="/applications">Review applications</a>
        <a class="secondary" href="/insights">Review application analytics</a>
      </section>

      {#if nextItems.length}
        <section class="panel development-section" aria-labelledby="development-agenda-title">
          <p class="eyebrow">COMING UP</p>
          <h2 id="development-agenda-title">Next milestones</h2>
          <ol class="development-agenda">
            {#each nextItems as item (item.id)}
              <li><a href={item.href ?? '/coming-up'}>{item.title}</a><time>{dateLabel(item.startsAt)}</time></li>
            {/each}
          </ol>
        </section>
      {/if}
    </aside>
  </section>
</main>

<style>
  .development-page { display: grid; gap: 15px; }
  .development-metrics { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 10px; }
  .development-metrics article { display: grid; gap: 4px; padding: 14px; }
  .development-metrics span { color: var(--mx-muted); font-size: 10px; }
  .development-metrics strong { font-size: 25px; font-variant-numeric: tabular-nums; }
  .development-metrics small { color: var(--mx-muted); font-size: 9px; }
  .development-grid { display: grid; grid-template-columns: minmax(0,1.4fr) minmax(280px,.8fr); align-items: start; gap: 13px; }
  .development-main, .development-side { display: grid; gap: 13px; min-width: 0; }
  .development-section { display: grid; align-content: start; gap: 12px; }
  .development-section-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .development-section h2 { margin: 2px 0 4px; font-size: 16px; }
  .development-section-heading p:not(.eyebrow), .development-section > p:not(.eyebrow) { margin: 0; color: var(--mx-muted); font-size: 10px; line-height: 1.6; }
  .development-career-list, .development-task-list { display: grid; gap: 9px; }
  .development-career { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--mx-border); border-radius: 10px; }
  .development-career-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .development-career h3 { margin: 0; font-size: 12px; }
  .development-career h3 a { color: var(--mx-text); text-decoration: none; }
  .development-career h3 a:hover { text-decoration: underline; }
  .development-career-top p { margin: 3px 0 0; color: var(--mx-muted); font-size: 9px; }
  .development-progress-track { height: 6px; overflow: hidden; border-radius: 999px; background: var(--mx-border); }
  .development-progress-track span { display: block; height: 100%; border-radius: inherit; background: var(--mx-accent-strong); }
  .development-career-footer { display: flex; justify-content: space-between; gap: 10px; color: var(--mx-muted); font-size: 9px; }
  .development-career-notes { margin: 0; color: var(--mx-muted); font-size: 10px; white-space: pre-wrap; }
  .development-task { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 0; border-top: 1px solid var(--mx-border); }
  .development-task > div { display: grid; gap: 3px; min-width: 0; }
  .development-task strong { font-size: 11px; }
  .development-task span, .development-task p { margin: 0; color: var(--mx-muted); font-size: 9px; }
  .development-task a { flex: 0 0 auto; }
  .development-upcoming-list, .development-agenda { display: grid; gap: 10px; margin: 0; padding-left: 18px; }
  .development-upcoming-list li, .development-agenda li { display: grid; gap: 3px; }
  .development-upcoming-list li > div { display: grid; gap: 3px; }
  .development-upcoming-list strong, .development-agenda a { font-size: 10px; }
  .development-upcoming-list span { color: var(--mx-muted); font-size: 9px; }
  .development-upcoming-list time, .development-agenda time { color: var(--mx-muted); font-size: 9px; }
  .development-evidence-count { display: flex; align-items: baseline; gap: 7px; }
  .development-evidence-count strong { font-size: 26px; }
  .development-evidence-count span { color: var(--mx-muted); font-size: 9px; }
  .development-empty { display: grid; gap: 7px; padding: 12px; }
  .development-empty strong { font-size: 12px; }
  .development-empty p { margin: 0; color: var(--mx-muted); font-size: 10px; line-height: 1.5; }
  @media (max-width: 900px) {
    .development-grid { grid-template-columns: minmax(0,1fr); }
    .development-metrics { grid-template-columns: repeat(2,minmax(0,1fr)); }
  }
  @media (max-width: 540px) {
    .development-career-top, .development-career-footer { align-items: flex-start; flex-direction: column; }
    .development-task { align-items: flex-start; flex-direction: column; }
  }
</style>
