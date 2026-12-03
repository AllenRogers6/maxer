<script lang="ts">
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import type { PageData } from './$types.js';

  export let data: PageData;

  let query = '';
  $: filteredJobs = data.jobs.filter((job) =>
    [job.title, job.employerName, job.locationText ?? ''].join(' ').toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase())
  );
  $: describedJobs = filteredJobs.filter((job) => Boolean(job.descriptionText?.trim())).length;

  function jobStatus(job: PageData['jobs'][number]): string {
    return job.hasApplication ? 'Application in progress' :
      job.disposition === 'applied' ? 'Applied' : 'Saved job';
  }
</script>

<svelte:head>
  <title>Tailor a resume · Maxer</title>
  <meta name="description" content="Choose a saved opportunity and create a separate, evidence-based version of your resume." />
</svelte:head>

<main class="content standalone tailoring-hub">
  <PageHeader
    title="Tailor a resume"
    description="Choose a saved opportunity. Maxer will create a separate draft from your confirmed profile, prioritize relevant evidence, and keep the original unchanged."
  >
    <svelte:fragment slot="actions">
      <a class="secondary" href="/resumes">Profile & documents</a>
      <a class="quiet-button" href="/">Find jobs</a>
    </svelte:fragment>
  </PageHeader>

  <section class="tailor-hub-intro" aria-label="Tailoring overview">
    <div class="tailor-hub-copy">
      <p class="eyebrow">JOB-SPECIFIC RESUME WORKSPACE</p>
      <h2>Start with the role, finish with a resume you can stand behind.</h2>
      <p>Each version stays separate from your confirmed profile. Matching uses source-backed experience and skills; AI edits are optional, section-specific, and reviewed before they are saved.</p>
      <div class="tailor-hub-actions">
        <a class="primary" href={data.hasConfirmedProfile ? '#saved-jobs' : '/resumes'}>
          {data.hasConfirmedProfile ? 'Choose a saved job' : 'Confirm your profile'}
          <Icon name="arrow_forward" size={17} />
        </a>
        <a class="text-link" href="/resume-builder">Open Resume Studio</a>
      </div>
    </div>
    <div class="tailor-hub-stats" aria-label="Saved opportunities">
      <div><strong>{data.jobs.length}</strong><span>saved opportunities</span></div>
      <div><strong>{describedJobs}</strong><span>with job descriptions</span></div>
      <div><strong>{data.hasConfirmedProfile ? 'Ready' : 'Needed'}</strong><span>confirmed profile</span></div>
    </div>
  </section>

  {#if !data.hasConfirmedProfile}
    <section class="tailor-hub-empty">
      <Icon name="person_search" size={24} />
      <div>
        <h2>Confirm your profile first</h2>
        <p>Tailoring uses your confirmed profile as its source of truth. Imported resume text remains a draft until you review and confirm it.</p>
        <a class="primary" href="/resumes#profile">Review local profile</a>
      </div>
    </section>
  {:else}
    <section id="saved-jobs" class="tailor-hub-list">
      <div class="tailor-hub-list-heading">
        <div>
          <p class="eyebrow">YOUR OPPORTUNITIES</p>
          <h2>Choose a saved job</h2>
          <p class="muted">Only saved jobs and jobs in your application history appear here.</p>
        </div>
        <label class="tailor-hub-search" for="tailor-job-search">
          <Icon name="search" size={18} />
          <input id="tailor-job-search" bind:value={query} placeholder="Search title, employer, or location" />
        </label>
      </div>

      {#if data.jobs.length === 0}
        <div class="tailor-hub-empty">
          <Icon name="work_outline" size={24} />
          <div>
            <h2>No saved opportunities yet</h2>
            <p>Save a job from Find Jobs or add it to your application tracker. It will appear here as a tailoring destination.</p>
            <div class="tailor-hub-actions">
              <a class="primary" href="/">Find jobs</a>
              <a class="secondary" href="/applications">Open applications</a>
            </div>
          </div>
        </div>
      {:else if filteredJobs.length === 0}
        <div class="tailor-hub-empty">
          <Icon name="search_off" size={24} />
          <div><h2>No matching jobs</h2><p>Try another employer, role title, or location.</p></div>
        </div>
      {:else}
        <div class="tailor-job-grid">
          {#each filteredJobs as job (job.id)}
            <article class="tailor-job-card">
              <div class="tailor-job-main">
                <div class="tailor-job-title">
                  <h3>{job.title}</h3>
                  <Badge tone={job.hasApplication || job.disposition === 'applied' ? 'info' : 'neutral'}>{jobStatus(job)}</Badge>
                </div>
                <p class="tailor-job-employer">{job.employerName}</p>
                <p class="tailor-job-location">{job.locationText || 'Location not specified'}</p>
                <div class="tailor-job-meta">
                  <span><Icon name="description" size={15} />{job.descriptionText?.trim() ? 'Description available' : 'Title-only matching'}</span>
                  <span><Icon name="schedule" size={15} />Seen {new Date(job.lastSeenAt).toLocaleDateString()}</span>
                </div>
              </div>
              <div class="tailor-job-actions">
                <a class="primary" href={'/tailor/' + job.id}>Tailor this job <Icon name="arrow_forward" size={17} /></a>
                {#if job.manualUrl}
                  <a class="text-link" href={job.manualUrl} target="_blank" rel="noopener noreferrer">View original posting</a>
                {/if}
              </div>
            </article>
          {/each}
        </div>
      {/if}
    </section>
  {/if}
</main>

<style>
  .tailoring-hub { display: grid; gap: 22px; }
  .tailoring-hub :global(.ui-page-header) { margin-bottom: 0; }
  .tailoring-hub :global(.ui-page-description) { max-width: 760px; }
  .tailor-hub-intro {
    display: grid;
    grid-template-columns: minmax(0, 1.6fr) minmax(220px, .8fr);
    gap: 24px;
    padding: clamp(20px, 3vw, 32px);
    border: 1px solid var(--mx-border);
    border-radius: 14px;
    background: var(--mx-surface);
  }
  .tailor-hub-copy { display: grid; align-content: center; gap: 10px; }
  .tailor-hub-copy .eyebrow, .tailor-hub-list-heading .eyebrow { margin: 0; color: var(--mx-accent-strong); font-size: 10px; font-weight: 800; letter-spacing: .12em; }
  .tailor-hub-copy h2 { max-width: 25ch; margin: 0; font-size: clamp(22px, 3vw, 30px); line-height: 1.18; letter-spacing: -.03em; }
  .tailor-hub-copy > p:not(.eyebrow) { max-width: 70ch; margin: 0; color: var(--mx-muted); font-size: 13px; }
  .tailor-hub-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 6px; }
  .tailor-hub-actions .primary, .tailor-job-actions .primary { display: inline-flex; min-height: 44px; align-items: center; justify-content: center; gap: 8px; padding: 9px 14px; text-decoration: none; }
  .tailor-hub-stats { display: grid; grid-template-columns: 1fr; align-content: center; gap: 0; border-left: 1px solid var(--mx-border); padding-left: 24px; }
  .tailor-hub-stats > div { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--mx-border); }
  .tailor-hub-stats > div:last-child { border-bottom: 0; }
  .tailor-hub-stats strong { font-size: 21px; font-variant-numeric: tabular-nums; }
  .tailor-hub-stats span { color: var(--mx-muted); font-size: 11px; text-align: right; }
  .tailor-hub-list { display: grid; gap: 16px; }
  .tailor-hub-list-heading { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 14px; }
  .tailor-hub-list-heading h2 { margin: 3px 0; font-size: 20px; }
  .tailor-hub-list-heading .muted { margin: 0; font-size: 12px; }
  .tailor-hub-search { display: flex; width: min(100%, 380px); min-height: 44px; align-items: center; gap: 8px; padding: 0 10px; border: 1px solid var(--mx-border); border-radius: 9px; background: var(--mx-surface); color: var(--mx-muted); }
  .tailor-hub-search input { min-height: 42px; padding-inline: 2px; border: 0; background: transparent; box-shadow: none; }
  .tailor-job-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .tailor-job-card { display: flex; min-width: 0; flex-direction: column; justify-content: space-between; gap: 16px; padding: 18px; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface); }
  .tailor-job-title { display: flex; flex-wrap: wrap; align-items: start; justify-content: space-between; gap: 8px; }
  .tailor-job-title h3 { min-width: 0; margin: 0; font-size: 15px; line-height: 1.35; }
  .tailor-job-employer { margin: 6px 0 2px; color: var(--mx-text); font-size: 12px; font-weight: 650; }
  .tailor-job-location { margin: 0; color: var(--mx-muted); font-size: 11px; }
  .tailor-job-meta { display: flex; flex-wrap: wrap; gap: 8px 14px; margin-top: 13px; }
  .tailor-job-meta span { display: inline-flex; align-items: center; gap: 5px; color: var(--mx-muted); font-size: 10px; }
  .tailor-job-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding-top: 12px; border-top: 1px solid var(--mx-border); }
  .tailor-job-actions .primary { margin-right: auto; }
  .tailor-hub-empty { display: flex; align-items: start; gap: 14px; padding: 20px; border: 1px dashed var(--mx-border-strong); border-radius: 12px; background: var(--mx-surface); }
  .tailor-hub-empty > :global(.material-symbols-outlined) { color: var(--mx-accent-strong); }
  .tailor-hub-empty h2 { margin: 0 0 5px; font-size: 17px; }
  .tailor-hub-empty p { max-width: 68ch; margin: 0 0 12px; color: var(--mx-muted); font-size: 12px; }
  @media (max-width: 760px) {
    .tailor-hub-intro { grid-template-columns: 1fr; }
    .tailor-hub-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--mx-border); border-left: 0; padding: 8px 0 0; }
    .tailor-hub-stats > div { grid-template-columns: 1fr; gap: 2px; padding: 8px; border-right: 1px solid var(--mx-border); border-bottom: 0; }
    .tailor-hub-stats > div:last-child { border-right: 0; }
    .tailor-hub-stats span { text-align: left; }
    .tailor-job-grid { grid-template-columns: 1fr; }
    .tailor-hub-list-heading { align-items: stretch; flex-direction: column; }
    .tailor-hub-search { width: 100%; }
  }
</style>
