<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  export let data:PageData;
  $: analytics=data.analytics;
  $: recommendationPlatform=data.recommendationPlatform;
  $: recommendationModel=data.recommendationModel;
  $: recommendationTasks=data.recommendationTasks;
  $: recommendationSemantic=data.recommendationSemantic;
  $: maxDaily=Math.max(1,...analytics.daily.map(day=>day.jobsAdded));
  $: maxApplied=Math.max(1,...analytics.daily.map(day=>day.applicationsApplied));
  $: maxSearch=Math.max(1,...analytics.topSearches.map(item=>item.count));
  function dayLabel(date:string){return new Date(date+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'})}
</script>
<svelte:head><title>Insights · Maxer</title><meta name="description" content="Your personal job-search analytics and national labor-market demand data."/></svelte:head>
<main class="content standalone insights-page">
  <PageHeader eyebrow="YOUR WORKSPACE DATA" title="Insights & trends" description="Understand your search activity, job pipeline, and the roles appearing in the sources you follow.">
    <svelte:fragment slot="actions"><a class="secondary" href="/categories">Manage categories</a></svelte:fragment>
  </PageHeader>
  <div class="insight-metric-grid">
    <Card padding="md"><span class="metric-label">Jobs collected · all time</span><strong class="metric-number">{analytics.metrics.totalJobs.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.jobsAdded30.toLocaleString()} added in 30 days</span></Card>
    <Card padding="md"><span class="metric-label">Applications applied · last 30 days</span><strong class="metric-number">{analytics.metrics.applied30.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.appliedAllTime.toLocaleString()} applied all time</span></Card>
    <Card padding="md"><span class="metric-label">Applications tracked</span><strong class="metric-number">{analytics.metrics.applicationsTotal.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.applicationsCreated30.toLocaleString()} new in 30 days</span></Card>
    <Card padding="md"><span class="metric-label">Searches · retained history</span><strong class="metric-number">{analytics.metrics.totalSearches.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.views30.toLocaleString()} job views in 30 days</span></Card>
    <Card padding="md"><span class="metric-label">Apply link opens · 30 days</span><strong class="metric-number">{analytics.metrics.applyOpens30.toLocaleString()}</strong><span class="fine-print">Opens of original employer apply links</span></Card>
    <Card padding="md"><span class="metric-label">Jobs saved · all time</span><strong class="metric-number">{analytics.metrics.savedJobs.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.saved30.toLocaleString()} save events in 30 days</span></Card>
  </div>

  <Card padding="lg">
    <div class="insight-card-heading">
      <div><h2>Match-score calibration</h2><p class="fine-print">Observed precision among your highest-scored jobs with explicit saved, applied, or hidden feedback.</p></div>
      <Badge tone={analytics.matchingCalibration.ready ? 'success' : 'warning'}>
        {analytics.matchingCalibration.totalLabels} labeled decisions
      </Badge>
    </div>
    <div class="insight-metric-grid">
      {#each analytics.matchingCalibration.atK as item (item.k)}
        <div class="insight-metric">
          <span class="metric-label">Precision@{item.k}</span>
          <strong class="metric-number">{item.precisionAtK === null ? '—' : (item.precisionAtK * 100).toFixed(0) + '%'}</strong>
          <span class="fine-print">{item.positive} positive · {item.negative} hidden · {Math.round(item.labelCoverage * 100)}% labeled</span>
        </div>
      {/each}
    </div>
    <p class="fine-print">{analytics.matchingCalibration.note}</p>
  </Card>

  <Card padding="lg">
    <div class="insight-card-heading">
      <div><h2>Recommendation engagement</h2><p class="fine-print">Locally recorded recommendation exposures, clicks, and feedback. Jobs that were never shown are not treated as dislikes.</p></div>
      <Badge tone="info">Last 30 days</Badge>
    </div>
    <div class="insight-metric-grid">
      <div class="insight-metric"><span class="metric-label">Impressions</span><strong class="metric-number">{analytics.recommendationEngagement.impressions30.toLocaleString()}</strong><span class="fine-print">Recommendation cards shown</span></div>
      <div class="insight-metric"><span class="metric-label">Clicks</span><strong class="metric-number">{analytics.recommendationEngagement.clicks30.toLocaleString()}</strong><span class="fine-print">Posting and role opens</span></div>
      <div class="insight-metric"><span class="metric-label">Click-through rate</span><strong class="metric-number">{analytics.recommendationEngagement.clickThroughRate === null ? '—' : (analytics.recommendationEngagement.clickThroughRate * 100).toFixed(1) + '%'}</strong><span class="fine-print">Clicks divided by impressions</span></div>
      <div class="insight-metric"><span class="metric-label">Feedback</span><strong class="metric-number">{analytics.recommendationEngagement.feedback30.toLocaleString()}</strong><span class="fine-print">Reason-coded adjustments</span></div>
    </div>
    {#if analytics.recommendationEngagement.sections.length}
      <h3 class="subsection-title">Performance by recommendation section</h3>
      <div class="trend-role-list">
        {#each analytics.recommendationEngagement.sections as section (section.section)}
          <div class="trend-role-row">
            <div><strong>{section.section.replaceAll('-', ' ')}</strong><p class="fine-print">{section.impressions} impressions · {section.clicks} clicks · {section.feedback} feedback</p></div>
            <Badge>{section.clickThroughRate === null ? '—' : (section.clickThroughRate * 100).toFixed(1) + '% CTR'}</Badge>
          </div>
        {/each}
      </div>
    {:else}
      <p class="empty-hint">Recommendation engagement appears after you open the suggestions panel and interact with suggested jobs.</p>
    {/if}
  </Card>


  <Card padding="lg">
    <div class="insight-card-heading">
      <div><h2>Recommendation conversion funnel</h2><p class="fine-print">Attribution is linked to recommendation impressions and the application pipeline. Conversion rates use impressions as the denominator.</p></div>
      <Badge tone="info">Last {recommendationPlatform.windowDays} days</Badge>
    </div>
    <div class="insight-metric-grid">
      <div class="insight-metric"><span class="metric-label">Saves</span><strong class="metric-number">{recommendationPlatform.saves.toLocaleString()}</strong><span class="fine-print">{recommendationPlatform.saveRate === null ? '—' : (recommendationPlatform.saveRate * 100).toFixed(1) + '% of impressions'}</span></div>
      <div class="insight-metric"><span class="metric-label">Applications</span><strong class="metric-number">{recommendationPlatform.applications.toLocaleString()}</strong><span class="fine-print">{recommendationPlatform.applicationRate === null ? '—' : (recommendationPlatform.applicationRate * 100).toFixed(1) + '% of impressions'}</span></div>
      <div class="insight-metric"><span class="metric-label">Interviews / assessments</span><strong class="metric-number">{recommendationPlatform.interviews.toLocaleString()}</strong><span class="fine-print">{recommendationPlatform.interviewRate === null ? '—' : (recommendationPlatform.interviewRate * 100).toFixed(1) + '% of impressions'}</span></div>
      <div class="insight-metric"><span class="metric-label">Offers</span><strong class="metric-number">{recommendationPlatform.offers.toLocaleString()}</strong><span class="fine-print">{recommendationPlatform.offerRate === null ? '—' : (recommendationPlatform.offerRate * 100).toFixed(1) + '% of impressions'}</span></div>
      <div class="insight-metric"><span class="metric-label">Negative feedback</span><strong class="metric-number">{recommendationPlatform.negativeFeedback.toLocaleString()}</strong><span class="fine-print">Explicit feedback only</span></div>
    </div>
    {#if recommendationPlatform.sections.length}
      <h3 class="subsection-title">Section-level conversion</h3>
      <div class="trend-role-list">
        {#each recommendationPlatform.sections as section (section.section)}
          <div class="trend-role-row">
            <div>
              <strong>{section.section.replaceAll('-', ' ')}</strong>
              <p class="fine-print">{section.impressions} impressions · {section.clicks} clicks · {section.saves} saves · {section.applications} applications</p>
            </div>
            <div class="trend-row-metrics">
              <Badge>{section.ctr === null ? '—' : (section.ctr * 100).toFixed(1) + '% CTR'}</Badge>
              <Badge tone="success">{section.applicationRate === null ? '—' : (section.applicationRate * 100).toFixed(1) + '% apply'}</Badge>
            </div>
          </div>
        {/each}
      </div>
    {:else}
      <p class="empty-hint">Section conversion appears after recommendation impressions are recorded.</p>
    {/if}
  </Card>

  <Card padding="lg">
    <div class="insight-card-heading">
      <div><h2>Learned ranking model</h2><p class="fine-print">L2-regularized logistic regression trained only on recommendation impressions with explicit positive or negative feedback, then evaluated on a later-time holdout.</p></div>
      <Badge tone={recommendationModel.ready ? 'success' : 'warning'}>{recommendationModel.ready ? 'Model active' : 'Collecting labels'}</Badge>
    </div>
    <div class="insight-metric-grid">
      <div class="insight-metric"><span class="metric-label">Attributed training samples</span><strong class="metric-number">{recommendationModel.samples.toLocaleString()}</strong><span class="fine-print">Minimum 50 labels with at least 10 positive and 10 negative</span></div>
      <div class="insight-metric"><span class="metric-label">Holdout Precision@10</span><strong class="metric-number">{recommendationModel.evaluation.precisionAtK == null ? '—' : (recommendationModel.evaluation.precisionAtK * 100).toFixed(1) + '%'}</strong><span class="fine-print">Temporal holdout</span></div>
      <div class="insight-metric"><span class="metric-label">Holdout NDCG@10</span><strong class="metric-number">{recommendationModel.evaluation.ndcgAtK == null ? '—' : (recommendationModel.evaluation.ndcgAtK * 100).toFixed(1) + '%'}</strong><span class="fine-print">Ranking quality</span></div>
      <div class="insight-metric"><span class="metric-label">Brier score</span><strong class="metric-number">{recommendationModel.evaluation.brierScore == null ? '—' : recommendationModel.evaluation.brierScore.toFixed(3)}</strong><span class="fine-print">Lower is better</span></div>
      <div class="insight-metric"><span class="metric-label">Expected calibration error</span><strong class="metric-number">{recommendationModel.evaluation.expectedCalibrationError == null ? '—' : (recommendationModel.evaluation.expectedCalibrationError * 100).toFixed(1) + '%'}</strong><span class="fine-print">Lower probability calibration error is better</span></div>
      <div class="insight-metric"><span class="metric-label">MRR</span><strong class="metric-number">{recommendationModel.evaluation.mrr == null ? '—' : recommendationModel.evaluation.mrr.toFixed(3)}</strong><span class="fine-print">Mean reciprocal rank</span></div>
    </div>
    <p class="fine-print">{recommendationModel.trainedAt ? 'Last trained ' + new Date(recommendationModel.trainedAt).toLocaleString() : 'The deterministic content ranker remains active until enough attributed labels exist.'}</p>
  </Card>

  <Card padding="lg">
    <div class="insight-card-heading">
      <div><h2>Recommendation background processing</h2><p class="fine-print">Durable SQLite tasks are leased to the local worker and retried after recoverable errors.</p></div>
      <Badge tone={recommendationTasks.failed ? 'warning' : 'success'}>{recommendationTasks.failed ? recommendationTasks.failed + ' failed' : 'Queue healthy'}</Badge>
    </div>
    <div class="insight-metric-grid">
      <div class="insight-metric"><span class="metric-label">Pending</span><strong class="metric-number">{recommendationTasks.pending}</strong></div>
      <div class="insight-metric"><span class="metric-label">Running</span><strong class="metric-number">{recommendationTasks.running}</strong></div>
      <div class="insight-metric"><span class="metric-label">Completed</span><strong class="metric-number">{recommendationTasks.completed.toLocaleString()}</strong></div>
      <div class="insight-metric"><span class="metric-label">Failed</span><strong class="metric-number">{recommendationTasks.failed}</strong></div>
    </div>
    {#if recommendationTasks.lastError}<p class="error" role="status">Latest task error: {recommendationTasks.lastError}</p>{/if}
    <p class="fine-print">Semantic index: {recommendationSemantic.indexedJobs.toLocaleString()} / {recommendationSemantic.totalJobs.toLocaleString()} jobs · runtime {recommendationSemantic.runtimeInstalled ? 'installed' : 'not installed'} · model {recommendationSemantic.modelInstalled ? 'installed' : 'not installed'}.</p>
  </Card>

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

  <DisclosureSection id="insights-search-history" title="More options" summary="Explore detailed search and category activity" tier="more">
<section class="insight-two-column">
    <Card padding="lg">
      <h2>Most searched keywords</h2><p class="fine-print">Based on searches retained locally for up to 180 days.</p>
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
</DisclosureSection>

  <DisclosureSection id="insights-source-trends" title="More options" summary="Compare posting trends and popular roles" tier="more">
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
      <div class="insight-card-heading">
        <div><h2>In-demand occupations across the U.S.</h2><p class="fine-print">Ranked by projected average annual openings from the U.S. Bureau of Labor Statistics, not by activity recorded in this workspace.</p></div>
        <Badge tone="info">National data</Badge>
      </div>
      {#if data.marketDemand?.occupations.length}
        <div class="compact-job-list">
          {#each data.marketDemand.occupations as occupation}
            <a class="compact-job-row" href={'/?q='+encodeURIComponent(occupation.title)}>
              <span><strong>{occupation.title}</strong><small>SOC {occupation.soc} · {occupation.medianAnnualWage === null ? 'Median wage unavailable' : '
  </section>
</DisclosureSection>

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

  <DisclosureSection id="insights-occupational-forecast" title="Advanced insights" summary="Review national occupational projections and methodology" tier="advanced" description="National forecasts are not a prediction of your personal hiring prospects or entry-level pay.">
<section class="projection-section">
    <div class="projection-heading">
      <div><p class="eyebrow">NATIONAL OCCUPATIONAL FORECAST</p><h2>Roles projected to grow, 2025–2035</h2><p class="fine-print">U.S. Bureau of Labor Statistics · released {new Date(data.occupationalOutlook.releaseDate+'T12:00:00').toLocaleDateString()}</p></div>
      <Badge tone="info">National data</Badge>
    </div>
    <div class="projection-grid">
      <Card padding="lg">
        <div class="projection-subheading"><div><h3>Fastest percentage growth</h3><p class="fine-print">Occupations expected to grow fastest proportionally.</p></div><a href={data.occupationalOutlook.fastestGrowingUrl} target="_blank" rel="noopener noreferrer">BLS table</a></div>
        <div class="projection-list">
          {#each data.occupationalOutlook.fastestGrowing as occupation,index}
            <article class="projection-row">
              <span class="projection-rank">{index+1}</span>
              <div class="projection-main"><strong>{occupation.title}</strong><small>SOC {occupation.soc} · ${occupation.medianAnnualWage.toLocaleString()} median annual wage (2025)</small></div>
              <div class="projection-stat"><strong>+{occupation.growthPercent.toFixed(1)}%</strong><small>{occupation.employmentChangeThousands.toFixed(1)}k jobs</small></div>
            </article>
          {/each}
        </div>
      </Card>
      <Card padding="lg">
        <div class="projection-subheading"><div><h3>Largest projected job gains</h3><p class="fine-print">Occupations expected to add the most jobs in total.</p></div><a href={data.occupationalOutlook.largestGainsUrl} target="_blank" rel="noopener noreferrer">BLS table</a></div>
        <div class="projection-list">
          {#each data.occupationalOutlook.largestGains as occupation,index}
            <article class="projection-row">
              <span class="projection-rank">{index+1}</span>
              <div class="projection-main"><strong>{occupation.title}</strong><small>SOC {occupation.soc} · $ {occupation.medianAnnualWage.toLocaleString()} median annual wage (2025)</small></div>
              <div class="projection-stat"><strong>{occupation.employmentChangeThousands.toFixed(1)}k</strong><small>+{occupation.growthPercent.toFixed(1)}%</small></div>
            </article>
          {/each}
        </div>
      </Card>
    </div>
    <Card padding="lg" className="outlook-disclaimer">
      <h3>How to interpret this forecast</h3>
      <p>These are national employment projections, not guarantees that a specific employer will hire or that a role is accessible without the required training. Wage figures are 2025 U.S. median annual wages, not entry-level pay estimates.</p>
      <p class="fine-print">The BLS projection is national, while Maxer’s posting trends are drawn from your enabled sources and selected region. Use both together rather than treating either as a personal prediction.</p>
      <a href={data.occupationalOutlook.methodologyUrl} target="_blank" rel="noopener noreferrer">BLS methodology and data overview</a>
    </Card>
  </section>
</DisclosureSection>
  <p class="fine-print insights-updated">Updated {new Date(analytics.generatedAt).toLocaleString()}</p>
</main>
+occupation.medianAnnualWage.toLocaleString()+' median annual wage (2025)'}</small></span>
              <Badge>{occupation.annualOpenings.toLocaleString()} openings / year</Badge>
            </a>
          {/each}
        </div>
        <p class="fine-print">BLS 2025–2035 projections. Annual openings include both newly created jobs and replacement demand from workers leaving or changing occupations; they are not a count of currently advertised vacancies.</p>
        <p class="fine-print"><a href={data.marketDemand.sourceUrl} target="_blank" rel="noopener noreferrer">BLS occupational projections and source data</a> · {data.marketDemand.stale ? 'Showing the last successfully retrieved snapshot.' : 'Refreshed '+new Date(data.marketDemand.fetchedAt).toLocaleString()}</p>
      {:else}
        <p class="empty-hint">National labor-market data is temporarily unavailable. This section does not substitute local views, saves, or application activity for market demand.</p>
        <p class="fine-print"><a href="https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm" target="_blank" rel="noopener noreferrer">Open the BLS source table</a></p>
      {/if}
    </Card>
  </section>
</DisclosureSection>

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

  <DisclosureSection id="insights-occupational-forecast" title="Advanced insights" summary="Review national occupational projections and methodology" tier="advanced" description="National forecasts are not a prediction of your personal hiring prospects or entry-level pay.">
<section class="projection-section">
    <div class="projection-heading">
      <div><p class="eyebrow">NATIONAL OCCUPATIONAL FORECAST</p><h2>Roles projected to grow, 2025–2035</h2><p class="fine-print">U.S. Bureau of Labor Statistics · released {new Date(data.occupationalOutlook.releaseDate+'T12:00:00').toLocaleDateString()}</p></div>
      <Badge tone="info">National data</Badge>
    </div>
    <div class="projection-grid">
      <Card padding="lg">
        <div class="projection-subheading"><div><h3>Fastest percentage growth</h3><p class="fine-print">Occupations expected to grow fastest proportionally.</p></div><a href={data.occupationalOutlook.fastestGrowingUrl} target="_blank" rel="noopener noreferrer">BLS table</a></div>
        <div class="projection-list">
          {#each data.occupationalOutlook.fastestGrowing as occupation,index}
            <article class="projection-row">
              <span class="projection-rank">{index+1}</span>
              <div class="projection-main"><strong>{occupation.title}</strong><small>SOC {occupation.soc} · ${occupation.medianAnnualWage.toLocaleString()} median annual wage (2025)</small></div>
              <div class="projection-stat"><strong>+{occupation.growthPercent.toFixed(1)}%</strong><small>{occupation.employmentChangeThousands.toFixed(1)}k jobs</small></div>
            </article>
          {/each}
        </div>
      </Card>
      <Card padding="lg">
        <div class="projection-subheading"><div><h3>Largest projected job gains</h3><p class="fine-print">Occupations expected to add the most jobs in total.</p></div><a href={data.occupationalOutlook.largestGainsUrl} target="_blank" rel="noopener noreferrer">BLS table</a></div>
        <div class="projection-list">
          {#each data.occupationalOutlook.largestGains as occupation,index}
            <article class="projection-row">
              <span class="projection-rank">{index+1}</span>
              <div class="projection-main"><strong>{occupation.title}</strong><small>SOC {occupation.soc} · $ {occupation.medianAnnualWage.toLocaleString()} median annual wage (2025)</small></div>
              <div class="projection-stat"><strong>{occupation.employmentChangeThousands.toFixed(1)}k</strong><small>+{occupation.growthPercent.toFixed(1)}%</small></div>
            </article>
          {/each}
        </div>
      </Card>
    </div>
    <Card padding="lg" className="outlook-disclaimer">
      <h3>How to interpret this forecast</h3>
      <p>These are national employment projections, not guarantees that a specific employer will hire or that a role is accessible without the required training. Wage figures are 2025 U.S. median annual wages, not entry-level pay estimates.</p>
      <p class="fine-print">The BLS projection is national, while Maxer’s posting trends are drawn from your enabled sources and selected region. Use both together rather than treating either as a personal prediction.</p>
      <a href={data.occupationalOutlook.methodologyUrl} target="_blank" rel="noopener noreferrer">BLS methodology and data overview</a>
    </Card>
  </section>
</DisclosureSection>
  <p class="fine-print insights-updated">Updated {new Date(analytics.generatedAt).toLocaleString()}</p>
</main>
