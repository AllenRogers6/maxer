<script lang="ts">
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  export let data:PageData;
  $: analytics=data.analytics;
  $: maxDaily=Math.max(1,...analytics.daily.map(day=>day.jobsAdded));
  $: maxApplied=Math.max(1,...analytics.daily.map(day=>day.applicationsApplied));
  $: maxSearch=Math.max(1,...analytics.topSearches.map(item=>item.count));
  $: maxCategory=Math.max(1,...analytics.risingCategories.map(item=>item.recent));
  function dayLabel(date:string){return new Date(date+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'})}
</script>
<svelte:head><title>Insights · Maxer</title><meta name="description" content="Your personal job-search analytics and local job-market signals."/></svelte:head>
<main class="content standalone insights-page">
  <PageHeader eyebrow="YOUR WORKSPACE DATA" title="Insights & trends" description="Understand your search activity, job pipeline, and the roles appearing in the sources you follow.">
    <svelte:fragment slot="actions"><a class="secondary" href="/categories">Manage categories</a></svelte:fragment>
  </PageHeader>
  <div class="insight-metric-grid">
    <Card padding="md"><span class="metric-label">Jobs collected · all time</span><strong class="metric-number">{analytics.metrics.totalJobs.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.jobsAdded30.toLocaleString()} added in 30 days</span></Card>
    <Card padding="md"><span class="metric-label">Applications applied · last 30 days</span><strong class="metric-number">{analytics.metrics.applied30.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.appliedAllTime.toLocaleString()} applied all time</span></Card>
    <Card padding="md"><span class="metric-label">Applications tracked</span><strong class="metric-number">{analytics.metrics.applicationsTotal.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.savedJobs.toLocaleString()} saved jobs</span></Card>
    <Card padding="md"><span class="metric-label">Searches · all time</span><strong class="metric-number">{analytics.metrics.totalSearches.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.views30.toLocaleString()} job views in 30 days</span></Card>
  </div>

  <section class="insight-chart-grid">
    <Card padding="lg">
      <div class="insight-card-heading"><div><h2>Jobs collected</h2><p class="fine-print">New job postings first seen each day · last 30 days</p></div><Badge tone="info">30 days</Badge></div>
      <div class="trend-chart" role="img" aria-label="Daily jobs collected over the last 30 days">
        {#each analytics.daily as day (day.date)}
          <div class="trend-column"><span class="trend-value">{day.jobsAdded}</span><div class="trend-bar jobs-bar" style={'height:'+Math.max(2,day.jobsAdded/maxDaily*100)+'%'}></div><span class="trend-date">{dayLabel(day.date).split(' ')[1]}</span></div>
        {/each}
      </div>
      <div class="chart-axis"><span>{dayLabel(analytics.daily[0]?.date ?? new Date().toISOString())}</span><span>Today</span></div>
    </Card>
    <Card padding="lg">
      <div class="insight-card-heading"><div><h2>Applications submitted</h2><p class="fine-print">Status changed to applied · last 30 days</p></div><Badge tone="success">30 days</Badge></div>
      <div class="trend-chart" role="img" aria-label="Daily applications submitted over the last 30 days">
        {#each analytics.daily as day (day.date)}
          <div class="trend-column"><span class="trend-value">{day.applicationsApplied}</span><div class="trend-bar applied-bar" style={'height:'+Math.max(2,day.applicationsApplied/maxApplied*100)+'%'}></div><span class="trend-date">{dayLabel(day.date).split(' ')[1]}</span></div>
        {/each}
      </div>
      <div class="chart-axis"><span>{dayLabel(analytics.daily[0]?.date ?? new Date().toISOString())}</span><span>Today</span></div>
    </Card>
  </section>

  <section class="insight-two-column">
    <Card padding="lg">
      <h2>Most searched keywords</h2><p class="fine-print">Based on searches recorded in this workspace.</p>
      {#if analytics.topSearches.length}
        <div class="ranked-list">
          {#each analytics.topSearches as item,index}
            <div class="ranked-row"><span class="rank-index">{index+1}</span><div class="ranked-main"><strong>{item.label}</strong><div class="rank-track"><span style={'width:'+(item.count/maxSearch*100)+'%'}></span></div></div><strong class="rank-count">{item.count}</strong></div>
          {/each}
        </div>
      {:else}<p class="empty-hint">Search history will appear after you run job searches.</p>{/if}
      {#if analytics.topSearchCategories.length}
        <h3 class="subsection-title">Most searched categories (inferred)</h3>
        <div class="chip-list">{#each analytics.topSearchCategories as item}<Badge>{item.label} · {item.count}</Badge>{/each}</div>
      {/if}
    </Card>
    <Card padding="lg">
      <h2>Your most active job categories</h2><p class="fine-print">Categories with the largest number of collected postings.</p>
      {#if analytics.activeCategories.length}
        <div class="ranked-list">
          {#each analytics.activeCategories as item,index}
            <div class="ranked-row"><span class="rank-index">{index+1}</span><div class="ranked-main"><strong>{item.label}</strong><div class="rank-track"><span style={'width:'+(item.count/Math.max(1,...analytics.activeCategories.map(row=>row.count))*100)+'%'}></span></div></div><strong class="rank-count">{item.count}</strong></div>
          {/each}
        </div>
      {:else}<p class="empty-hint">Categories will populate as jobs are collected.</p>{/if}
    </Card>
  </section>

  <section class="insight-two-column">
    <Card padding="lg">
      <h2>Roles trending in your sources</h2><p class="fine-print">Posting growth compares the last 30 days with the preceding 30 days in your own source collection.</p>
      {#if analytics.risingCategories.length}
        <div class="trend-role-list">
          {#each analytics.risingCategories as category}
            <div class="trend-role-row"><div><strong>{category.name}</strong><p class="fine-print">{category.recent} recent · {category.previous} previous period</p></div><Badge tone={category.changePercent>=0?'success':'warning'}>{category.previous===0?'New':(category.changePercent>0?'+':'')+category.changePercent+'%'}</Badge></div>
          {/each}
        </div>
      {:else}<p class="empty-hint">Trend signals need at least one month of posting history.</p>{/if}
    </Card>
    <Card padding="lg">
      <h2>Popular jobs in your workspace</h2><p class="fine-print">Ranked by your recorded views, saves, and application starts—not global Maxer activity.</p>
      {#if analytics.popularJobs.length}
        <div class="compact-job-list">
          {#each analytics.popularJobs as job}
            <a class="compact-job-row" href={'/?job='+job.id}><span><strong>{job.title}</strong><small>{job.employerName} · {job.locationText??'Location not listed'}</small></span><Badge>{job.count} interactions</Badge></a>
          {/each}
        </div>
      {:else}<p class="empty-hint">Open or save jobs to build your personal popularity signals.</p>{/if}
    </Card>
  </section>

  <Card padding="lg">
    <div class="insight-card-heading"><div><h2>Under-the-radar opportunities</h2><p class="fine-print">Less frequently collected titles with relatively strong match scores in your current data.</p></div><Badge tone="success">Explore</Badge></div>
    {#if analytics.nicheJobs.length}
      <div class="niche-job-grid">
        {#each analytics.nicheJobs as job}
          <article class="niche-job-card"><div><strong>{job.title}</strong><small>{job.employerName} · {job.locationText??'Location not listed'}</small></div><Badge tone="success">{job.score}/100 match</Badge><a href={'/?job='+job.id}>Review opportunity</a></article>
        {/each}
      </div>
    {:else}<p class="empty-hint">No under-the-radar roles match your current thresholds yet. More postings and a confirmed resume profile improve this list.</p>{/if}
  </Card>

  <Card padding="lg" className="outlook-disclaimer">
    <h2>Long-term job outlook</h2>
    <p>{analytics.outlookNote}</p>
    <p class="fine-print">Maxer currently surfaces short-term demand signals from your own search sources. It does not present these as statistically valid predictions of which careers will be most desired in future years.</p>
  </Card>
  <p class="fine-print insights-updated">Updated {new Date(analytics.generatedAt).toLocaleString()}</p>
</main>
