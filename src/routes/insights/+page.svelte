<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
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
  let marketDialogOpen = false;
  let marketListKind: 'growth' | 'employment' | 'gains' = 'growth';
  let marketSearch = '';
  let marketPage = 0;
  const marketPageSize = 25;
  $: marketRows = marketListKind === 'employment' ? data.marketData?.mostEmployed ?? [] : marketListKind === 'gains' ? data.marketData?.largestGains ?? [] : data.marketData?.fastestGrowing ?? [];
  $: marketFilteredRows = marketRows.filter((occupation) =>
    !marketSearch.trim() ||
    occupation.title.toLocaleLowerCase().includes(marketSearch.trim().toLocaleLowerCase()) ||
    occupation.soc.toLocaleLowerCase().includes(marketSearch.trim().toLocaleLowerCase())
  );
  $: marketPageCount = Math.max(1, Math.ceil(marketFilteredRows.length / marketPageSize));
  $: marketPageRows = marketFilteredRows.slice(marketPage * marketPageSize, (marketPage + 1) * marketPageSize);
  $: marketDialogTitle = marketListKind === 'employment' ? 'Most-employed occupations' : marketListKind === 'gains' ? 'Largest projected job gains' : 'Fastest-growing occupations';
  function openMarketList(kind: 'growth' | 'employment' | 'gains') { marketListKind=kind; marketSearch=''; marketPage=0; marketDialogOpen=true; }
  function resetMarketPage() { marketPage=0; }
  function formatEmployment(value: number | null) { return value === null ? '—' : new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:1}).format(value); }
  function formatWage(value: number | null) { return value === null ? 'Wage unavailable' : new Intl.NumberFormat(undefined,{style:'currency',currency:'USD',maximumFractionDigits:0}).format(value); }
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

  <section class="insight-two-column">
  <Card padding="lg">
    <div class="insight-card-heading"><div><h2>Fastest-growing occupations nationally</h2><p class="fine-print">U.S. Bureau of Labor Statistics projections, ranked by projected employment growth from 2025 to 2035.</p></div><Badge tone="info">National data</Badge></div>
    {#if data.marketData?.fastestGrowing.length}
      <div class="compact-job-list">{#each data.marketData.fastestGrowing.slice(0,8) as occupation,index}
        <div class="compact-job-row"><span><strong>{index+1}. {occupation.title}</strong><small>SOC {occupation.soc} · {formatEmployment(occupation.annualOpenings)} projected annual openings</small></span><Badge tone="success">+{occupation.growthPercent?.toFixed(1)}%</Badge></div>
      {/each}</div>
      <button class="secondary" type="button" onclick={() => openMarketList('growth')}>Show more</button>
      <p class="fine-print">2025–2035 employment projections, not recent job-ad volume.</p>
    {:else}<p class="empty-hint">National occupation-growth data is temporarily unavailable.</p>{/if}
  </Card>
  <Card padding="lg">
    <div class="insight-card-heading"><div><h2>Most-employed occupations in the U.S.</h2><p class="fine-print">Ranked by national occupation employment estimates from the BLS May 2025 OEWS release.</p></div><Badge tone="info">National data</Badge></div>
    {#if data.marketData?.mostEmployed.length}
      <div class="compact-job-list">{#each data.marketData.mostEmployed.slice(0,8) as occupation,index}
        <div class="compact-job-row"><span><strong>{index+1}. {occupation.title}</strong><small>SOC {occupation.soc} · {formatWage(occupation.annualMeanWage)}</small></span><Badge>{formatEmployment(occupation.currentEmployment)} employed</Badge></div>
      {/each}</div>
      <button class="secondary" type="button" onclick={() => openMarketList('employment')}>Show more</button>
      <p class="fine-print">Employment estimates describe people employed in each occupation, not advertised vacancies or activity in this workspace.</p>
    {:else}<p class="empty-hint">National employment data is temporarily unavailable.</p>{/if}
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

  <DisclosureSection id="insights-occupational-forecast" title="Advanced insights" summary="National occupation projections and methodology" tier="advanced" description="National employment statistics, not live vacancy counts.">
<section class="projection-section">
  <div class="projection-heading"><div><p class="eyebrow">NATIONAL OCCUPATIONAL FORECAST</p><h2>Roles projected to grow, 2025–2035</h2><p class="fine-print">BLS projections · published {new Date(data.marketData?.projectionsPublishedAt ?? '2026-08-27').toLocaleDateString()}</p></div><Badge tone="info">National data</Badge></div>
  {#if data.marketData}
    <div class="projection-grid">
      <Card padding="lg"><div class="projection-subheading"><div><h3>Fastest percentage growth</h3><p class="fine-print">Detailed occupations ranked by projected percentage employment growth.</p></div><a href={data.marketData.projectionsSourceUrl} target="_blank" rel="noopener noreferrer">BLS table</a></div>
        <div class="projection-list">{#each data.marketData.fastestGrowing.slice(0,10) as occupation,index}
          <article class="projection-row"><span class="projection-rank">{index+1}</span><div class="projection-main"><strong>{occupation.title}</strong><small>SOC {occupation.soc} · {occupation.medianAnnualWage === null ? 'Median wage unavailable' : '$'+occupation.medianAnnualWage.toLocaleString()+' median annual wage (2025)'}</small></div><div class="projection-stat"><strong>+{occupation.growthPercent?.toFixed(1)}%</strong><small>{formatEmployment(occupation.employmentChange)} jobs</small></div></article>
        {/each}</div>
        <button class="secondary" type="button" onclick={() => openMarketList('growth')}>Show more</button>
      </Card>
      <Card padding="lg"><div class="projection-subheading"><div><h3>Largest projected job gains</h3><p class="fine-print">Occupations expected to add the most jobs in total.</p></div><a href={data.marketData.projectionsSourceUrl} target="_blank" rel="noopener noreferrer">BLS table</a></div>
        <div class="projection-list">{#each data.marketData.largestGains.slice(0,10) as occupation,index}
          <article class="projection-row"><span class="projection-rank">{index+1}</span><div class="projection-main"><strong>{occupation.title}</strong><small>SOC {occupation.soc} · {occupation.medianAnnualWage === null ? 'Median wage unavailable' : '$'+occupation.medianAnnualWage.toLocaleString()+' median annual wage (2025)'}</small></div><div class="projection-stat"><strong>{formatEmployment(occupation.employmentChange)}</strong><small>+{occupation.growthPercent?.toFixed(1)}%</small></div></article>
        {/each}</div>
        <button class="secondary" type="button" onclick={() => openMarketList('gains')}>Show more</button>
      </Card>
    </div>
    <p class="fine-print">Refresh interval controls when Maxer rechecks BLS. The underlying data changes only when BLS publishes a new release. Employment period: {data.marketData.employmentReferencePeriod}. Last fetched {new Date(data.marketData.fetchedAt).toLocaleString()}{data.marketData.stale ? ' · showing saved data after a refresh issue.' : ''}.</p>
  {:else}<p class="empty-hint">BLS data temporarily unavailable. Local workspace activity is not used as a fallback.</p>{/if}
  <Card padding="lg" className="outlook-disclaimer"><h3>How to interpret this forecast</h3><p>Annual openings include replacement demand as well as net growth. The projections are not live advertised vacancies.</p><p class="fine-print">Employment counts and wages use BLS May 2025 OEWS. Projected growth and openings use the BLS 2025–2035 projections.</p><a href="https://www.bls.gov/emp/documentation/data-overview.htm" target="_blank" rel="noopener noreferrer">BLS projections methodology</a> · <a href="https://www.bls.gov/oes/" target="_blank" rel="noopener noreferrer">BLS OEWS</a></Card>
</section>
</DisclosureSection>
  <Dialog bind:open={marketDialogOpen} title={marketDialogTitle} description="Search and browse the full national occupation ranking.">
  <label>Search occupations<input type="search" bind:value={marketSearch} oninput={resetMarketPage} placeholder="Search job title or SOC code" /></label>
  {#if marketFilteredRows.length}
    <div class="projection-list market-dialog-list">{#each marketPageRows as occupation,index}
      <article class="projection-row">
        <span class="projection-rank">{marketPage * marketPageSize + index + 1}</span>
        <div class="projection-main">
          <strong>{occupation.title}</strong>
          <small>SOC {occupation.soc} · {occupation.medianAnnualWage === null ? 'Median wage unavailable' : '$' + occupation.medianAnnualWage.toLocaleString() + ' median annual wage (2025)'} · {formatEmployment(occupation.annualOpenings)} annual openings</small>
        </div>
        {#if marketListKind === 'employment'}
          <Badge>{formatEmployment(occupation.currentEmployment)} employed</Badge>
        {:else if marketListKind === 'gains'}
          <Badge>{formatEmployment(occupation.employmentChange)} projected job gains</Badge>
        {:else}
          <Badge tone="success">+{occupation.growthPercent?.toFixed(1) ?? '—'}%</Badge>
        {/if}
      </article>
    {/each}</div>
    <div class="market-pagination">
      <button class="secondary" type="button" disabled={marketPage === 0} onclick={() => marketPage = Math.max(0, marketPage - 1)}>Previous</button>
      <span aria-live="polite">Page {marketPage + 1} of {marketPageCount} · {marketFilteredRows.length} occupations</span>
      <button class="secondary" type="button" disabled={marketPage + 1 >= marketPageCount} onclick={() => marketPage = Math.min(marketPageCount - 1, marketPage + 1)}>Next</button>
    </div>
  {:else}
    <p class="empty-hint">No occupations match this search.</p>
  {/if}
  </Dialog>
  <p class="fine-print insights-updated">Updated {new Date(analytics.generatedAt).toLocaleString()}</p>
</main>