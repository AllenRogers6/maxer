<script lang="ts">
  interface ApplicationActivity {
    occurredAt: string;
    fromStatus: string | null;
    toStatus: string;
  }

  interface ApplicationRecord {
    id: string;
    title: string;
    employerName: string;
    status: string;
    updatedAt?: string;
    history?: ApplicationActivity[];
    followUpAt?: string | null;
    preparation?: { missing?: string[]; checklistComplete?: boolean };
  }

  export let applications: ApplicationRecord[] = [];
  export let showStats = true;
  export let showQuickActions = true;
  export let showViewAllLink = true;

  const statusLabels: Record<string, string> = {
    saved: 'Saved', preparing: 'Preparing', ready: 'Ready', applied: 'Applied',
    assessment: 'Assessment', interview_requested: 'Interview requested',
    interview_scheduled: 'Interview scheduled', offer: 'Offer', rejected: 'Rejected',
    withdrawn: 'Withdrawn', closed: 'Closed'
  };

  function formatStatus(status: string): string {
    return statusLabels[status] ?? status.replace(/_/g, ' ').replace(/\\b\\w/g, (character) => character.toUpperCase());
  }

  const stageGroups = [
    { id: 'queued', label: 'Queued', statuses: ['saved', 'preparing', 'ready'] },
    { id: 'applied', label: 'Applied', statuses: ['applied'] },
    { id: 'interviewing', label: 'Interviewing', statuses: ['assessment', 'interview_requested', 'interview_scheduled'] },
    { id: 'offer', label: 'Offer', statuses: ['offer'] },
    { id: 'rejected', label: 'Rejected', statuses: ['rejected'] },
    { id: 'closed', label: 'Closed', statuses: ['withdrawn', 'closed'] }
  ];

  function countFor(statuses: string[]): number {
    return applications.filter((application) => statuses.includes(application.status)).length;
  }

  function lastActivityAt(application: ApplicationRecord): string {
    const timestamps = [application.updatedAt, ...(application.history ?? []).map((event) => event.occurredAt)]
      .filter((value): value is string => Boolean(value))
      .map((value) => Date.parse(value))
      .filter(Number.isFinite);
    return new Date(Math.max(0, ...timestamps)).toISOString();
  }

  function lastActivityLabel(application: ApplicationRecord): string {
    const latestEvent = [...(application.history ?? [])]
      .sort((first, second) => Date.parse(second.occurredAt) - Date.parse(first.occurredAt))[0];
    if (!latestEvent) return 'Added to tracker';
    return Date.parse(latestEvent.occurredAt) >= Date.parse(application.updatedAt ?? '')
      ? (latestEvent.fromStatus ? formatStatus(latestEvent.fromStatus) : 'Created') + ' → ' + formatStatus(latestEvent.toStatus)
      : 'Application details updated';
  }

  $: activeCount = applications.filter((application) => !['rejected', 'withdrawn', 'closed'].includes(application.status)).length;
  $: interviewCount = countFor(stageGroups[2]!.statuses);
  $: offerCount = countFor(stageGroups[3]!.statuses);
  $: needsAttention = applications.filter((application) =>
    !['applied', 'assessment', 'interview_requested', 'interview_scheduled', 'offer', 'rejected', 'withdrawn', 'closed'].includes(application.status) &&
    (application.preparation?.missing?.length ?? 0) > 0
  ).length;
  $: recentActivity = [...applications].sort((first, second) =>
    Date.parse(lastActivityAt(second)) - Date.parse(lastActivityAt(first))
  ).slice(0, 3);
</script>

<section class="application-pipeline" aria-labelledby="application-pipeline-title">
  <div class="pipeline-heading">
    <div>
      <p class="eyebrow">APPLICATION OVERVIEW</p>
      <h2 id="application-pipeline-title">Your pipeline</h2>
      <p class="muted">A quick view of where each opportunity stands.</p>
    </div>
    {#if showQuickActions}
    <div class="pipeline-quick-actions">
      <a class="secondary" href="/application-sessions">Review queue</a>
      <a class="primary" href="/">Find jobs</a>
    </div>
    {/if}
  </div>
  {#if showStats}
    <div class="pipeline-stats">
      <article><span>Active opportunities</span><strong>{activeCount}</strong></article>
      <article><span>Applied</span><strong>{countFor(stageGroups[1]!.statuses)}</strong></article>
      <article><span>Interviewing</span><strong>{interviewCount}</strong></article>
      <article><span>Offers</span><strong>{offerCount}</strong></article>
      <article><span>Needs attention</span><strong>{needsAttention}</strong></article>
    </div>
  {/if}
  <div class="pipeline-track" role="list" aria-label="Application stages">
    {#each stageGroups as stage, index}
      <div class="pipeline-stage" role="listitem">
        <span class="pipeline-stage-marker">{countFor(stage.statuses)}</span>
        <span class="pipeline-stage-label">{stage.label}</span>
        {#if index < stageGroups.length - 1}<span class="pipeline-stage-connector" aria-hidden="true"></span>{/if}
      </div>
    {/each}
  </div>
  <section class="pipeline-recent" aria-labelledby="pipeline-recent-title">
    <div class="pipeline-recent-heading">
      <h3 id="pipeline-recent-title">Recent activity</h3>
      {#if showViewAllLink}<a href="/applications">View all applications</a>{/if}
    </div>
    {#if recentActivity.length}
      <ol>
        {#each recentActivity as application (application.id)}
          <li>
            <a class="pipeline-activity-link" href={'/applications#application-' + application.id}>
              <span class="pipeline-activity-main">
                <strong>{application.title}</strong>
                <small>{application.employerName} · {lastActivityLabel(application)}</small>
              </span>
              <time datetime={lastActivityAt(application)}>{new Date(lastActivityAt(application)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</time>
            </a>
          </li>
        {/each}
      </ol>
    {:else}
      <p class="pipeline-empty">No applications tracked yet. Save a job and use Track to add your first opportunity.</p>
      <a class="secondary" href="/">Find jobs</a>
    {/if}
  </section>
  <p class="pipeline-footnote">Status changes in Maxer update your tracker only. They do not submit, withdraw, or change an application on an employer website.</p>
</section>
