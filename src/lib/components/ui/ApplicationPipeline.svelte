<script lang="ts">
  export interface ApplicationRecord {
    id: string;
    title: string;
    employerName: string;
    status: string;
    followUpAt?: string | null;
    preparation?: { missing?: string[]; checklistComplete?: boolean };
  }

  export let applications: ApplicationRecord[] = [];

  const stageGroups = [
    { id: 'queued', label: 'Queued', statuses: ['saved', 'preparing', 'ready'] },
    { id: 'applied', label: 'Applied', statuses: ['applied'] },
    { id: 'interviewing', label: 'Interviewing', statuses: ['assessment', 'interview_requested', 'interview_scheduled'] },
    { id: 'offer', label: 'Offer', statuses: ['offer'] },
    { id: 'closed', label: 'Closed', statuses: ['rejected', 'withdrawn', 'closed'] }
  ];

  $: countFor = (statuses: string[]) => applications.filter((application) => statuses.includes(application.status)).length;
  $: activeCount = applications.filter((application) => !['rejected', 'withdrawn', 'closed'].includes(application.status)).length;
  $: interviewCount = countFor(stageGroups[2]!.statuses);
  $: offerCount = countFor(stageGroups[3]!.statuses);
  $: needsAttention = applications.filter((application) =>
    !['applied', 'assessment', 'interview_requested', 'interview_scheduled', 'offer', 'rejected', 'withdrawn', 'closed'].includes(application.status) &&
    (application.preparation?.missing?.length ?? 0) > 0
  ).length;
</script>

<section class="application-pipeline content standalone" aria-labelledby="application-pipeline-title">
  <div class="pipeline-heading">
    <div>
      <p class="eyebrow">APPLICATION OVERVIEW</p>
      <h2 id="application-pipeline-title">Your pipeline</h2>
      <p class="muted">A quick view of where each opportunity stands.</p>
    </div>
    <div class="pipeline-quick-actions">
      <a class="secondary" href="/application-sessions">Review queue</a>
      <a class="primary" href="/">Find jobs</a>
    </div>
  </div>
  <div class="pipeline-stats">
    <article><span>Active opportunities</span><strong>{activeCount}</strong></article>
    <article><span>Applied</span><strong>{countFor(stageGroups[1]!.statuses)}</strong></article>
    <article><span>Interviewing</span><strong>{interviewCount}</strong></article>
    <article><span>Offers</span><strong>{offerCount}</strong></article>
    <article><span>Needs attention</span><strong>{needsAttention}</strong></article>
  </div>
  <div class="pipeline-track" aria-label="Application stages">
    {#each stageGroups as stage, index}
      <div class="pipeline-stage">
        <span class="pipeline-stage-marker">{countFor(stage.statuses)}</span>
        <span class="pipeline-stage-label">{stage.label}</span>
        {#if index < stageGroups.length - 1}<span class="pipeline-stage-connector" aria-hidden="true"></span>{/if}
      </div>
    {/each}
  </div>
  <p class="pipeline-footnote">Status changes in Maxer update your tracker only. They do not submit, withdraw, or change an application on an employer website.</p>
</section>
