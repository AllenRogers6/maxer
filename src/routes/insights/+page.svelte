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
  $: localAiInsights=data.localAiInsights;
  let rerankerBusy=false;
  let rerankerError='';
  let rerankedJobs:Array<{id:string;title:string;employerName:string}>=[];
  async function rerankLocalJobs(){
    rerankerBusy=true; rerankerError=''; rerankedJobs=[];
    try{
      const candidates=localAiInsights.rerankerCandidates.slice(0,50);
      const response=await fetch('/api/recommendations/rerank',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jobIds:candidates.map(item=>item.id)})});
      const result=await response.json() as {result?:{orderedIds:string[]};error?:string};
      if(!response.ok||!result.result) throw new Error(result.error ?? 'Local reranking could not be completed.');
      rerankedJobs=result.result.orderedIds.map(id=>candidates.find(item=>item.id===id)).filter((item):item is typeof candidates[number]=>Boolean(item));
    }catch(error){rerankerError=error instanceof Error?error.message:'Local reranking could not be completed.';}
    finally{rerankerBusy=false;}
  }
  let vectorBenchmark=data.recommendationVectorBenchmark;
  let benchmarkBusy=false;
  let benchmarkError='';
  async function runVectorBenchmark(){
    benchmarkBusy=true; benchmarkError='';
    try{
      const response=await fetch('/api/recommendations/semantic/benchmark',{method:'POST'});
      const result=await response.json() as {benchmark?:(NonNullable<typeof vectorBenchmark>&{ready?:boolean;reason?:string});error?:string};
      if(!result.benchmark) throw new Error(result.error ?? 'Vector benchmark could not run.');
      if(result.benchmark.ready) vectorBenchmark=result.benchmark;
      else benchmarkError=result.benchmark.reason ?? 'At least 100 indexed jobs are required for a meaningful top-50 comparison.';
    }catch(error){benchmarkError=error instanceof Error?error.message:'Vector benchmark could not run.';}
    finally{benchmarkBusy=false;}
  }
  $: maxDaily=Math.max(1,...analytics.daily.map(day=>day.jobsAdded));
  $: maxApplied=Math.max(1,...analytics.daily.map(day=>day.applicationsApplied));
  $: maxSearch=Math.max(1,...analytics.topSearches.map(item=>item.count));
  function dayLabel(date:string){return new Date(date+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'})}
  function formatRate(value:number|null){return value===null?'—':(value*100).toFixed(0)+'%'}
  function formatDays(value:number|null){return value===null?'—':value.toLocaleString(undefined,{maximumFractionDigits:1})+' days'}
  let marketDialogOpen = false;
  let marketListKind: 'growth' | 'employment' | 'gains' | 'openings' | 'underRadar' = 'growth';
  let marketSearch = '';
  let marketPage = 0;
  const marketPageSize = 25;
  $: marketRows = data.marketData?.kind !== 'bls' ? [] : marketListKind === 'employment' ? data.marketData.mostEmployed : marketListKind === 'gains' ? data.marketData.largestGains : marketListKind === 'openings' ? data.marketData.mostOpenings : marketListKind === 'underRadar' ? data.marketData.underRadar : data.marketData.fastestGrowing;
  $: marketFilteredRows = marketRows.filter((occupation) =>
    !marketSearch.trim() ||
    occupation.title.toLocaleLowerCase().includes(marketSearch.trim().toLocaleLowerCase()) ||
    occupation.soc.toLocaleLowerCase().includes(marketSearch.trim().toLocaleLowerCase())
  );
  $: marketPageCount = Math.max(1, Math.ceil(marketFilteredRows.length / marketPageSize));
  $: marketPageRows = marketFilteredRows.slice(marketPage * marketPageSize, (marketPage + 1) * marketPageSize);
  $: marketDialogTitle = marketListKind === 'employment' ? 'Most-employed occupations' : marketListKind === 'gains' ? 'Largest projected job gains' : marketListKind === 'openings' ? 'Most annual job openings' : marketListKind === 'underRadar' ? 'Less obvious high-opening occupations' : 'Fastest-growing occupations';
  function openMarketList(kind: 'growth' | 'employment' | 'gains' | 'openings' | 'underRadar') { marketListKind=kind; marketSearch=''; marketPage=0; marketDialogOpen=true; }
  function resetMarketPage() { marketPage=0; }
  function formatEmployment(value: number | null) { return value === null ? '—' : new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:1}).format(value); }
  function formatWage(value: number | null) { return value === null ? 'Wage unavailable' : new Intl.NumberFormat(undefined,{style:'currency',currency:'USD',maximumFractionDigits:0}).format(value); }
</script>
<svelte:head>
  <title>Insights · Maxer</title>
  <meta name="description" content="Explore your job-search activity, recommendation quality, career-market demand, and local matching signals." />
</svelte:head>
<main class="content standalone insights-page insights-redesign">
  <PageHeader
    title="Insights"
    description="A clear view of your search momentum, job fit, recommendations, and the wider labor market."
  >
    <svelte:fragment slot="actions">
      <a class="secondary" href="/preferences#market-data-refresh-setting">Data settings</a>
      <a class="secondary" href="/categories">Manage categories</a>
    </svelte:fragment>
  </PageHeader>
  <nav class="insights-section-nav" aria-label="Insights sections">
    <a href="#insights-overview">Overview</a>
    <a href="#insights-applications">Applications</a>
    <a href="#insights-fit">Profile fit</a>
    <a href="#insights-recommendations">Recommendations</a>
    <a href="#insights-market">Market &amp; discovery</a>
    <a href="#insights-search">Search history</a>
    <a href="#insights-system">System health</a>
  </nav>

  <section class="insights-section" id="insights-overview" aria-labelledby="insights-overview-title">
    <div class="insights-section-heading">
      <div><p class="eyebrow">01 · ACTIVITY</p><h2 id="insights-overview-title">Your search at a glance</h2><p>Workspace activity and recent momentum. Personal activity metrics are separate from national labor-market estimates.</p></div>
      <Badge tone="info">Updated {new Date(analytics.generatedAt).toLocaleDateString()}</Badge>
    </div>
    <div class="insight-metric-grid insight-overview-metrics">
    <Card padding="md"><span class="metric-label">Jobs collected · all time</span><strong class="metric-number">{analytics.metrics.totalJobs.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.jobsAdded30.toLocaleString()} added in 30 days</span></Card>
    <Card padding="md"><span class="metric-label">Applications applied · last 30 days</span><strong class="metric-number">{analytics.metrics.applied30.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.appliedAllTime.toLocaleString()} applied all time</span></Card>
    <Card padding="md"><span class="metric-label">Applications tracked</span><strong class="metric-number">{analytics.metrics.applicationsTotal.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.applicationsCreated30.toLocaleString()} new in 30 days</span></Card>
    <Card padding="md"><span class="metric-label">Searches · retained history</span><strong class="metric-number">{analytics.metrics.totalSearches.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.views30.toLocaleString()} job views in 30 days</span></Card>
    <Card padding="md"><span class="metric-label">Apply link opens · 30 days</span><strong class="metric-number">{analytics.metrics.applyOpens30.toLocaleString()}</strong><span class="fine-print">Opens of original employer apply links</span></Card>
    <Card padding="md"><span class="metric-label">Jobs saved · all time</span><strong class="metric-number">{analytics.metrics.savedJobs.toLocaleString()}</strong><span class="fine-print">{analytics.metrics.saved30.toLocaleString()} save events in 30 days</span></Card>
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
  </section>

  <section class="insights-section" id="insights-applications" aria-labelledby="insights-applications-title">
    <div class="insights-section-heading">
      <div>
        <p class="eyebrow">02 · APPLICATION OUTCOMES</p>
        <h2 id="insights-applications-title">Your application pipeline</h2>
        <p>Track what happens after submission, not just how many applications you send. Rates use submitted applications as the denominator unless noted.</p>
      </div>
      <a class="text-link" href="/applications">Review applications</a>
    </div>
    <div class="insight-metric-grid insight-application-outcomes">
      <Card padding="md">
        <span class="metric-label">Submitted</span>
        <strong class="metric-number">{analytics.applicationOutcomes.submitted.toLocaleString()}</strong>
        <span class="fine-print">Applications with a recorded submission</span>
      </Card>
      <Card padding="md">
        <span class="metric-label">Employer responses</span>
        <strong class="metric-number">{analytics.applicationOutcomes.responses.toLocaleString()}</strong>
        <span class="fine-print">{formatRate(analytics.applicationOutcomes.responseRate)} of submitted</span>
      </Card>
      <Card padding="md">
        <span class="metric-label">Interview stages</span>
        <strong class="metric-number">{analytics.applicationOutcomes.interviews.toLocaleString()}</strong>
        <span class="fine-print">{formatRate(analytics.applicationOutcomes.interviewRate)} of submitted</span>
      </Card>
      <Card padding="md">
        <span class="metric-label">Offers</span>
        <strong class="metric-number">{analytics.applicationOutcomes.offers.toLocaleString()}</strong>
        <span class="fine-print">{formatRate(analytics.applicationOutcomes.offerRate)} of submitted</span>
      </Card>
      <Card padding="md">
        <span class="metric-label">Rejections</span>
        <strong class="metric-number">{analytics.applicationOutcomes.rejections.toLocaleString()}</strong>
        <span class="fine-print">{analytics.applicationOutcomes.withdrawals.toLocaleString()} withdrawn</span>
      </Card>
      <Card padding="md">
        <span class="metric-label">Median time to response</span>
        <strong class="metric-number">{formatDays(analytics.applicationOutcomes.medianDaysToResponse)}</strong>
        <span class="fine-print">Based on dated status changes</span>
      </Card>
      <Card padding="md">
        <span class="metric-label">Median time to interview</span>
        <strong class="metric-number">{formatDays(analytics.applicationOutcomes.medianDaysToInterview)}</strong>
        <span class="fine-print">From recorded submission date</span>
      </Card>
    </div>
    <p class="fine-print">These are descriptive metrics from your locally tracked application history, not predictions about employer behavior. Timing is shown only where both submission and outcome timestamps are recorded.</p>
  </section>

  <section class="insights-section" id="insights-fit" aria-labelledby="insights-fit-title">
    <div class="insights-section-heading">
      <div><p class="eyebrow">02 · PERSONAL FIT</p><h2 id="insights-fit-title">Profile signals and data quality</h2><p>Use repeated job requirements and listing similarities as review cues—not automatic judgments or changes to your profile.</p></div>
      <a class="text-link" href="/resumes">Review resume profile</a>
    </div>
    <div class="insights-card-grid insights-card-grid--two">
      <Card padding="lg">
    <div class="insight-card-heading">
      <div><h2>Requirements appearing across saved jobs</h2><p class="fine-print">Repeated requirements that are not found in your confirmed profile text. This is a profile-document gap indicator, not proof that you lack the skill or experience.</p></div>
      <Badge tone="info">{localAiInsights.savedJobCount} saved jobs checked</Badge>
    </div>
    {#if localAiInsights.gaps.length}
      <div class="trend-role-list">
        {#each localAiInsights.gaps as gap}
          <div class="trend-role-row">
            <div><strong>{gap.requirement}</strong><p class="fine-print">{gap.category.replaceAll("-", " ")} · appears in {gap.savedJobCount} saved jobs</p><p class="fine-print">{gap.jobs.map(job => job.employerName + " · " + job.title).join(" / ")}</p></div>
            <div class="trend-row-metrics">{#each gap.jobs.slice(0, 3) as job}<a class="secondary" href={"/tailor/" + job.id}>Review job evidence</a>{/each}</div>
          </div>
        {/each}
      </div>
    {:else}<p class="empty-hint">No repeated profile-document gaps were found across saved jobs yet.</p>{/if}
    <p class="fine-print">Review and confirm relevant experience in <a href="/resumes">your resume profile</a>, or explore <a href="/career-finder">career guides</a>. Maxer will not add a qualification from a missing keyword.</p>
  </Card>
      <Card padding="lg">
    <div class="insight-card-heading">
      <div><h2>Possible duplicate postings</h2><p class="fine-print">MinHash/description similarity is grouped only when employer and title agree closely. Nothing is merged, deleted, or automatically hidden.</p></div>
      <Badge>{localAiInsights.nearDuplicates.length} candidate groups</Badge>
    </div>
    {#if localAiInsights.nearDuplicates.length}
      <div class="trend-role-list">
        {#each localAiInsights.nearDuplicates as group}
          <div class="trend-role-row">
            <div><strong>{group.employerName} · {group.title}</strong><p class="fine-print">{Math.round(group.similarity * 100)}% estimated description similarity · {group.jobIds.length} listings</p></div>
            <div class="trend-row-metrics">{#each group.jobIds as id}<a class="secondary" href={"/tailor/" + id}>Compare listing</a>{/each}</div>
          </div>
        {/each}
      </div>
    {:else}<p class="empty-hint">No likely duplicates found in the recent job sample.</p>{/if}
    <p class="fine-print">Compared {localAiInsights.duplicateCandidateCount} recent and saved listings. Similarity is a review hint, not proof that postings are identical.</p>
  </Card>
    </div>
  </section>

  <section class="insights-section" id="insights-recommendations" aria-labelledby="insights-recommendations-title">
    <div class="insights-section-heading">
      <div><p class="eyebrow">03 · RECOMMENDATIONS</p><h2 id="insights-recommendations-title">How recommendations perform</h2><p>Review engagement, downstream outcomes, and how well ranking aligns with the feedback you have recorded.</p></div>
      <Badge tone="info">Locally recorded signals</Badge>
    </div>
    <div class="insights-card-grid insights-card-grid--two">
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
    </div>
  </section>

  <section class="insights-section" id="insights-market" aria-labelledby="insights-market-title">
    <div class="insights-section-heading">
      <div><p class="eyebrow">04 · DISCOVERY</p><h2 id="insights-market-title">Career market and opportunity signals</h2><p>Compare locally collected postings with broader employment projections and emerging patterns.</p></div>
      {#if data.marketData?.kind === 'bls'}<Badge tone="info">U.S. projections</Badge>{:else if data.marketData?.kind === 'world-bank'}<Badge tone="info">International indicators</Badge>{:else}<Badge>Market data not configured</Badge>{/if}
    </div>
    {#if data.marketData?.kind === 'world-bank'}
    <Card padding="lg">
      <div class="insight-card-heading">
        <div><h2>Labor-market signals · {data.marketData.countryName}</h2><p class="fine-print">World Bank / ILO annual indicators · {data.marketData.scope === 'world' ? 'global aggregate' : data.marketData.countryCode}</p></div>
        <Badge tone="info">International data</Badge>
      </div>
      <div class="insight-metric-grid">
        {#each data.marketData.indicators as indicator (indicator.id)}
          <div class="insight-metric">
            <span class="metric-label">{indicator.label}</span>
            <strong class="metric-number">{indicator.value.toFixed(1)}{indicator.unit}</strong>
            <span class="fine-print">
              {indicator.year}
              {#if indicator.change === null}
                · no historical comparison
              {:else}
                · {indicator.change >= 0 ? '+' : ''}{indicator.change.toFixed(1)} percentage points since {indicator.previousYear}
              {/if}
            </span>
          </div>
        {/each}
      </div>
      <h3 class="subsection-title">What the data suggests</h3>
      <div class="trend-role-list">
        {#each data.marketData.insights as insight}
          <div class="trend-role-row">
            <div><strong>{insight.title}</strong><p class="fine-print">{insight.detail}</p></div>
            <Badge tone={insight.direction === 'positive' ? 'success' : insight.direction === 'negative' ? 'warning' : 'neutral'}>{insight.direction}</Badge>
          </div>
        {/each}
      </div>
      <p class="fine-print">{data.marketData.referenceNote}</p>
      <p class="fine-print">Last fetched {new Date(data.marketData.fetchedAt).toLocaleString()}{data.marketData.stale ? ' · saved data shown after a refresh issue' : ''} · <a href={data.marketData.sourceUrl} target="_blank" rel="noopener noreferrer">Open source data</a></p>
    </Card>
  {:else if data.marketData?.kind === 'bls'}
    <section class="insight-two-column">
      <Card padding="lg">
        <div class="insight-card-heading"><div><h2>Fastest-growing U.S. occupations</h2><p class="fine-print">Projected percentage employment growth from 2025 to 2035.</p></div><Badge tone="info">BLS</Badge></div>
        <div class="compact-job-list">{#each data.marketData.fastestGrowing.slice(0,12) as occupation,index}
          <div class="compact-job-row"><span><strong>{index+1}. {occupation.title}</strong><small>SOC {occupation.soc} · {formatEmployment(occupation.annualOpenings)} projected annual openings</small></span><Badge tone="success">+{occupation.growthPercent?.toFixed(1)}%</Badge></div>
        {/each}</div>
        <button class="secondary" type="button" onclick={() => openMarketList('growth')}>Browse all growth roles</button>
        <p class="fine-print">2025–2035 employment projections, not recent job-ad volume.</p>
      </Card>
      <Card padding="lg">
        <div class="insight-card-heading"><div><h2>Largest projected job gains</h2><p class="fine-print">Occupations expected to add the most jobs in total.</p></div><Badge tone="info">BLS</Badge></div>
        <div class="compact-job-list">{#each data.marketData.largestGains.slice(0,12) as occupation,index}
          <div class="compact-job-row"><span><strong>{index+1}. {occupation.title}</strong><small>SOC {occupation.soc} · {formatEmployment(occupation.annualOpenings)} annual openings</small></span><Badge>{formatEmployment(occupation.employmentChange)} jobs</Badge></div>
        {/each}</div>
        <button class="secondary" type="button" onclick={() => openMarketList('gains')}>Browse all projected gains</button>
        <p class="fine-print">Absolute job additions can reveal large opportunity areas that do not rank among the fastest-growing occupations.</p>
      </Card>
    </section>
    <Card padding="lg">
      <div class="insight-card-heading"><div><h2>Most-employed occupations in the U.S.</h2><p class="fine-print">May 2025 employment estimates; useful for understanding the size of established career fields.</p></div><Badge tone="info">BLS</Badge></div>
      <div class="compact-job-list">{#each data.marketData.mostEmployed.slice(0,8) as occupation,index}
        <div class="compact-job-row"><span><strong>{index+1}. {occupation.title}</strong><small>SOC {occupation.soc} · {formatWage(occupation.annualMeanWage)}</small></span><Badge>{formatEmployment(occupation.currentEmployment)} employed</Badge></div>
      {/each}</div>
      <button class="secondary" type="button" onclick={() => openMarketList('employment')}>Browse all occupations by employment</button>
      <p class="fine-print">Employment estimates describe people employed, not advertised vacancies.</p>
    </Card>
    <Card padding="lg">
      <div class="insight-card-heading">
        <div><h2>Less obvious occupations with strong openings</h2><p class="fine-print">Roles in the top quarter for annual openings, with non-negative projected growth, outside the 30 fastest-growing occupations. Annual openings include replacement demand.</p></div>
        <Badge tone="info">BLS · U.S.</Badge>
      </div>
      {#if data.marketData.underRadar.length}
        <div class="compact-job-list">
          {#each data.marketData.underRadar.slice(0,15) as occupation,index}
            <div class="compact-job-row">
              <span><strong>{index+1}. {occupation.title}</strong><small>{formatEmployment(occupation.annualOpenings)} annual openings · +{occupation.growthPercent?.toFixed(1)}% projected growth · {formatWage(occupation.medianAnnualWage)}</small></span>
            </div>
          {/each}
        </div>
        <button class="secondary" type="button" onclick={() => openMarketList('underRadar')}>Browse overlooked occupations</button>
      {:else}
        <p class="empty-hint">No roles met the current opening-volume and growth criteria in the latest BLS projection release.</p>
      {/if}
    </Card>
  {:else}
    <Card padding="lg"><h2>National labor-market data</h2><p class="empty-hint">Choose a data source in Preferences to load occupation forecasts or global and country labor-market indicators.</p><a class="secondary" href="/preferences#market-data-refresh-setting">Configure labor-market data</a></Card>
  {/if}
    <Card padding="lg">
    <div class="insight-card-heading"><div><h2>Under-the-radar opportunities</h2><p class="fine-print">A discovery score combines your match score (65%), title rarity (20%), and recency (15%). These are uncommon postings in your local collection, not necessarily rare occupations nationally.</p></div><Badge tone="success">Explore</Badge></div>
    {#if analytics.nicheJobs.length}
      <div class="niche-job-grid">
        {#each analytics.nicheJobs as job (job.id)}
          <article class="niche-job-card">
            <div><strong>{job.title}</strong><small>{job.employerName} · {job.locationText??'Location not listed'} · {job.ageDays} days since first seen</small></div>
            <div class="trend-row-metrics"><Badge tone="success">{job.score}/100 match</Badge><Badge>{job.discoveryScore}/100 discovery</Badge></div>
            {#if job.signals.length}<div class="chip-list">{#each job.signals as signal}<Badge tone="info">{signal}</Badge>{/each}</div>{/if}
            <a href={'/?job='+job.id}>Review opportunity</a>
          </article>
        {/each}
      </div>
    {:else}<p class="empty-hint">No under-the-radar roles match the current criteria yet. Collect more postings or adjust the search and matching preferences to widen discovery.</p>{/if}
  </Card>
    <section class="insight-chart-grid">
    <Card padding="lg">
      <h2>Job categories gaining momentum</h2>
      <p class="fine-print">New active postings in the last 30 days compared with the prior 30 days in this workspace.</p>
      {#if analytics.risingCategories.length}
        <div class="trend-role-list">
          {#each analytics.risingCategories as category}
            <div class="trend-role-row">
              <div><strong>{category.label}</strong><p class="fine-print">{category.currentCount} new postings · {category.previousCount} in prior period</p></div>
              <Badge tone={category.trend === 'rising' || category.trend === 'emerging' ? 'success' : category.trend === 'falling' ? 'warning' : 'neutral'}>{category.trend === 'emerging' ? 'New signal' : category.changePercent === null ? '—' : (category.changePercent >= 0 ? '+' : '') + category.changePercent.toFixed(0) + '%'}</Badge>
            </div>
          {/each}
        </div>
      {:else}<p class="empty-hint">Category momentum appears after enough postings have accumulated across two periods.</p>{/if}
    </Card>
    <Card padding="lg">
      <h2>New employers with multiple openings</h2>
      <p class="fine-print">Employers with at least two active postings first seen during the last 30 days.</p>
      {#if analytics.newEmployers.length}
        <div class="trend-role-list">
          {#each analytics.newEmployers as employer}
            <div class="trend-role-row"><div><strong>{employer.employerName}</strong><p class="fine-print">{employer.postingCount} postings · {employer.roleCount} distinct titles · {employer.roles.join(' · ')}</p></div><Badge tone="info">Hiring signal</Badge></div>
          {/each}
        </div>
      {:else}<p class="empty-hint">No employer has multiple newly collected openings in this period yet.</p>{/if}
    </Card>
    <Card padding="lg">
      <h2>Skills appearing in job descriptions</h2>
      <p class="fine-print">Frequency across active postings collected in the last 90 days; change compares each skill's share of postings with the prior 90 days.</p>
      {#if analytics.skillSignals.length}
        <div class="trend-role-list">
          {#each analytics.skillSignals as skill}
            <div class="trend-role-row">
              <div><strong>{skill.label}</strong><p class="fine-print">{skill.jobsMentioning} postings · {skill.sharePercent.toFixed(1)}% of recent descriptions · {skill.highMatchSharePercent === null ? 'No high-match sample' : skill.highMatchSharePercent.toFixed(1) + '% of 70+ match postings'}</p></div>
              <div class="trend-row-metrics">
                <Badge tone={skill.trend === 'rising' || skill.trend === 'new' ? 'success' : skill.trend === 'falling' ? 'warning' : 'neutral'}>{skill.changePercentagePoints === null ? 'Building baseline' : (skill.changePercentagePoints >= 0 ? '+' : '') + skill.changePercentagePoints.toFixed(1) + ' pp trend'}</Badge>
                {#if skill.fitLiftPercentagePoints !== null}<Badge tone={skill.fitLiftPercentagePoints > 1 ? 'success' : 'neutral'}>{skill.fitLiftPercentagePoints >= 0 ? '+' : ''}{skill.fitLiftPercentagePoints.toFixed(1)} pp fit lift</Badge>{/if}
              </div>
            </div>
          {/each}
        </div>
      {:else}<p class="empty-hint">Skill signals appear as job descriptions accumulate in your workspace.</p>{/if}
    </Card>
  </section>
  </section>

  <section class="insights-section" id="insights-search" aria-labelledby="insights-search-title">
    <div class="insights-section-heading">
      <div><p class="eyebrow">05 · SEARCH PATTERNS</p><h2 id="insights-search-title">What you have been exploring</h2><p>Review retained search terms and the categories represented in collected postings.</p></div>
    </div>
    <DisclosureSection id="insights-search-history" title="Search and category activity" summary="Explore detailed search and category activity" tier="more">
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
  </section>

  <section class="insights-section" id="insights-system" aria-labelledby="insights-system-title">
    <div class="insights-section-heading">
      <div><p class="eyebrow">06 · ADVANCED</p><h2 id="insights-system-title">Local intelligence tools</h2><p>Optional reranking, model evaluation, and background-worker diagnostics. These controls do not change saved job evidence or submit applications.</p></div>
    </div>
    <Card padding="lg">
    <div class="insight-card-heading">
      <div><h2>Optional local reranker</h2><p class="fine-print">Reorders up to 50 existing recent postings using your confirmed profile and local model. It does not add postings or alter qualification evidence.</p></div>
      <Badge>{localAiInsights.rerankerEnabled ? "Enabled" : "Off"}</Badge>
    </div>
    <button class="secondary" type="button" onclick={rerankLocalJobs} disabled={!localAiInsights.rerankerEnabled || !localAiInsights.rerankerCandidates.length || rerankerBusy}>{rerankerBusy ? "Reranking locally…" : "Rerank up to 50 recent jobs"}</button>
    {#if !localAiInsights.rerankerEnabled}<p class="fine-print">Enable the optional reranker in Preferences → Local AI → Local semantic matching. It is off by default.</p>{/if}
    {#if rerankerError}<p class="error" role="alert">{rerankerError}</p>{/if}
    {#if rerankedJobs.length}
      <ol class="trend-role-list">
        {#each rerankedJobs as job}
          <li class="trend-role-row"><div><strong>{job.title}</strong><p class="fine-print">{job.employerName}</p></div><a class="secondary" href={"/tailor/" + job.id}>Review job</a></li>
        {/each}
      </ol>
    {/if}
  </Card>
    <DisclosureSection id="insights-system-diagnostics" title="Model and processing diagnostics" summary="Training quality, semantic index status, task queue, and local vector benchmark" tier="advanced">
      <div class="insights-card-grid insights-card-grid--two">
        <Card padding="lg">
    <div class="insight-card-heading">
      <div><h2>Learned ranking model</h2><p class="fine-print">Pairwise learning-to-rank compares positive save/apply signals with negative hide feedback from the same recommendation session. A later-session holdout validates ranking; deterministic hard exclusions remain outside the learned model.</p></div>
      <Badge tone={recommendationModel.ready ? 'success' : 'warning'}>{recommendationModel.ready ? 'Model active' : 'Collecting labels'}</Badge>
    </div>
    <div class="insight-metric-grid">
      <div class="insight-metric"><span class="metric-label">Attributed training samples</span><strong class="metric-number">{recommendationModel.samples.toLocaleString()}</strong><span class="fine-print">Requires 50 within-session positive/negative pairs and five distinct sessions</span></div>
      <div class="insight-metric"><span class="metric-label">Holdout Precision@10</span><strong class="metric-number">{recommendationModel.evaluation.precisionAtK == null ? '—' : (recommendationModel.evaluation.precisionAtK * 100).toFixed(1) + '%'}</strong><span class="fine-print">Temporal holdout</span></div>
      <div class="insight-metric"><span class="metric-label">Holdout NDCG@10</span><strong class="metric-number">{recommendationModel.evaluation.ndcgAtK == null ? '—' : (recommendationModel.evaluation.ndcgAtK * 100).toFixed(1) + '%'}</strong><span class="fine-print">Ranking quality</span></div>
      <div class="insight-metric"><span class="metric-label">MRR</span><strong class="metric-number">{recommendationModel.evaluation.mrr == null ? '—' : recommendationModel.evaluation.mrr.toFixed(3)}</strong><span class="fine-print">Mean reciprocal rank</span></div>
    </div>
    <div class="insight-metric-grid">
      <div class="insight-metric"><span class="metric-label">Semantic weight</span><strong class="metric-number metric-number--compact">{recommendationModel.semanticCalibration.weightPercent.toFixed(1)}%</strong><span class="fine-print">{recommendationModel.semanticCalibration.ready ? "Feedback-calibrated" : "Default weight retained"}</span></div>
      <div class="insight-metric"><span class="metric-label">Semantic feedback</span><strong class="metric-number">{recommendationModel.semanticCalibration.sampleCount}</strong><span class="fine-print">{recommendationModel.semanticCalibration.positiveSamples} positive · {recommendationModel.semanticCalibration.negativeSamples} negative</span></div>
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
    <div class="stack-sm">
      <div class="row-wrap"><strong>Vector storage benchmark</strong><span class="fine-print">{vectorBenchmark ? "Measured " + new Date(vectorBenchmark.measuredAt).toLocaleString() : "Not measured yet"}</span></div>
      <button class="secondary" type="button" onclick={runVectorBenchmark} disabled={benchmarkBusy || !recommendationSemantic.modelInstalled || recommendationSemantic.dimensions !== 768 || recommendationSemantic.indexedJobs < 100}>{benchmarkBusy ? "Benchmarking…" : "Benchmark float32, int8, and 256 dimensions"}</button>
      {#if recommendationSemantic.dimensions !== 768}<p class="fine-print">Switch to 768 dimensions and allow its index to finish before comparing the 256-dimensional Matryoshka variant against the full baseline.</p>{/if}
      {#if benchmarkError}<p class="error" role="alert">{benchmarkError}</p>{/if}
      {#if vectorBenchmark}
        <div class="insight-metric-grid">
          <div class="insight-metric"><span class="metric-label">float32 scan</span><strong class="metric-number">{vectorBenchmark.float32ElapsedMs.toFixed(2)} ms</strong></div>
          <div class="insight-metric"><span class="metric-label">int8 scan</span><strong class="metric-number">{vectorBenchmark.int8ElapsedMs.toFixed(2)} ms</strong><span class="fine-print">{(vectorBenchmark.int8Top50Overlap * 100).toFixed(1)}% top-50 overlap</span></div>
          <div class="insight-metric"><span class="metric-label">256 dimensions</span><strong class="metric-number">{vectorBenchmark.dimensions256ElapsedMs.toFixed(2)} ms</strong><span class="fine-print">{(vectorBenchmark.matryoshkaTop50Overlap * 100).toFixed(1)}% top-50 overlap</span></div>
        </div>
        <p class="fine-print">Local scan time and top-50 overlap on {vectorBenchmark.sampleSize.toLocaleString()} indexed jobs. The benchmark does not switch vector storage or dimensions automatically.</p>
      {/if}
    </div>
  </Card>
      </div>
    </DisclosureSection>
  </section>

  {#if data.marketData?.kind === 'bls'}
  <Dialog bind:open={marketDialogOpen} title={marketDialogTitle} description="Search and browse the complete U.S. national occupation ranking.">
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
        {:else if marketListKind === 'openings' || marketListKind === 'underRadar'}
          <Badge>{formatEmployment(occupation.annualOpenings)} annual openings</Badge>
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
  {/if}
  <p class="fine-print insights-updated">Updated {new Date(analytics.generatedAt).toLocaleString()}</p>
</main><style>
  .metric-number--compact { font-size: 1rem; line-height: 1.25; font-weight: 700; letter-spacing: 0; }
  .insights-redesign { width: min(1460px, calc(100% - 48px)); max-width: none; padding-top: clamp(22px, 3vw, 38px); gap: 25px; }
  .insights-redesign :global(.ui-page-header) { align-items: center; margin: 0; padding: clamp(20px, 3vw, 30px); border: 1px solid var(--mx-border); border-radius: 20px; background: var(--mx-surface-muted); box-shadow: none; }
  .insights-redesign :global(.ui-page-header h1) { font-size: clamp(30px, 4vw, 42px); letter-spacing: -.055em; }
  .insights-redesign :global(.ui-page-description) { max-width: 680px; font-size: 13px; }
  .insights-redesign :global(.ui-page-eyebrow) { margin-bottom: 10px; }
  .insights-redesign :global(.ui-page-actions) { flex: 0 0 auto; }
  .insights-section-nav { position: sticky; top: 76px; z-index: 12; display: flex; align-items: center; gap: 5px; min-width: 0; padding: 6px; overflow-x: auto; border: 1px solid var(--mx-border); border-radius: 13px; background: var(--mx-surface); box-shadow: none; backdrop-filter: none; scrollbar-width: none; }
  .insights-section-nav::-webkit-scrollbar { display: none; }
  .insights-section-nav a { display: inline-flex; flex: 0 0 auto; align-items: center; min-height: 44px; padding: 7px 12px; border-radius: 8px; color: var(--mx-muted); font-size: 11px; font-weight: 750; text-decoration: none; transition: background var(--mx-motion-fast), color var(--mx-motion-fast); }
  .insights-section-nav a:hover, .insights-section-nav a:focus-visible { background: var(--mx-accent-soft); color: var(--mx-accent-strong); outline: none; }
  .insights-section { display: grid; gap: 14px; min-width: 0; scroll-margin-top: 132px; }
  .insights-section-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; min-width: 0; padding: 0 2px 12px; border-bottom: 1px solid var(--mx-border); }
  .insights-section-heading > div { display: grid; gap: 5px; min-width: 0; }
  .insights-section-heading .eyebrow { margin: 0; font-size: 10px; }
  .insights-section-heading h2 { margin: 0; color: var(--mx-text); font-size: clamp(18px, 2vw, 22px); font-weight: 820; letter-spacing: -.035em; }
  .insights-section-heading p:not(.eyebrow) { max-width: 780px; margin: 0; color: var(--mx-muted); font-size: 12px; line-height: 1.55; }
  .insights-section-heading > :global(.badge), .insights-section-heading > a { flex: 0 0 auto; }
  .insight-overview-metrics { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 11px; }
  .insights-card-grid { display: grid; gap: 14px; min-width: 0; }
  .insights-card-grid--two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .insights-card-grid > :global(.ui-card) { display: grid; align-content: start; min-width: 0; padding: clamp(16px, 2vw, 23px); border-radius: 16px; box-shadow: none; }
  .insights-redesign :global(.ui-card h2) { color: var(--mx-text); font-size: 15px; font-weight: 800; letter-spacing: -.025em; line-height: 1.35; }
  .insights-redesign :global(.ui-card .fine-print) { font-size: 12px; line-height: 1.55; }
  .insights-redesign :global(.insight-card-heading) { align-items: flex-start; gap: 12px; margin-bottom: 7px; }
  .insights-redesign :global(.insight-card-heading > div) { display: grid; gap: 5px; min-width: 0; }
  .insights-redesign :global(.insight-card-heading .fine-print) { margin: 0; }
  .insights-redesign :global(.insight-metric-grid) { gap: 9px; margin-top: 12px; }
  .insights-redesign :global(.insight-metric) { display: grid; align-content: start; gap: 6px; min-width: 0; padding: 12px; border: 1px solid var(--mx-border); border-radius: 11px; background: var(--mx-surface-muted); }
  .insights-redesign :global(.insight-metric .metric-number) { font-size: clamp(20px, 2vw, 28px); }
  .insights-redesign :global(.insight-metric .fine-print) { margin: 0; font-size: 11px; }
  .insights-redesign :global(.insight-chart-grid) { gap: 14px; }
  .insights-redesign :global(.trend-chart) { position: relative; height: 154px; margin-top: 17px; padding-top: 18px; background: repeating-linear-gradient(to bottom, transparent 0, transparent 37px, var(--mx-border) 38px, transparent 39px); }
  .insights-redesign :global(.trend-column) { gap: 5px; }
  .insights-redesign :global(.trend-bar) { min-height: 3px; border-radius: 5px 5px 2px 2px; }
  .insights-redesign :global(.trend-value) { font-size: 10px; font-weight: 750; }
  .insights-redesign :global(.trend-date) { font-size: 10px; }
  .insights-redesign :global(.chart-axis) { margin-top: 9px; font-size: 10px; }
  .insights-redesign :global(.trend-role-list), .insights-redesign :global(.ranked-list), .insights-redesign :global(.compact-job-list) { gap: 0; }
  .insights-redesign :global(.trend-role-row), .insights-redesign :global(.compact-job-row) { align-items: center; gap: 12px; min-width: 0; padding: 12px 0; border-bottom-color: color-mix(in srgb, var(--mx-border) 80%, transparent); }
  .insights-redesign :global(.trend-role-row > div:first-child) { min-width: 0; }
  .insights-redesign :global(.trend-role-row strong), .insights-redesign :global(.compact-job-row strong) { font-size: 11px; line-height: 1.4; }
  .insights-redesign :global(.trend-role-row p), .insights-redesign :global(.compact-job-row small) { font-size: 11px; line-height: 1.5; }
  .insights-redesign :global(.trend-row-metrics) { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; min-width: 0; }
  .insights-redesign :global(.trend-row-metrics .secondary) { min-height: 44px; padding: 6px 9px; font-size: 11px; }
  .insights-redesign :global(.subsection-title) { margin: 15px 0 10px; font-size: 12px; }
  .insights-redesign :global(.empty-hint) { margin: 10px 0 0; padding: 15px; border: 1px dashed var(--mx-border); border-radius: 11px; background: var(--mx-surface-muted); font-size: 12px; }
  .insights-redesign :global(.niche-job-grid) { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; margin-top: 10px; }
  .insights-redesign :global(.niche-job-card) { gap: 8px; padding: 12px; border-radius: 11px; }
  .insights-redesign :global(.niche-job-card strong) { font-size: 12px; }
  .insights-redesign :global(.niche-job-card small) { font-size: 11px; line-height: 1.5; }
  .insights-redesign :global(.niche-job-card a) { font-size: 11px; }
  .insights-redesign :global(.ranked-row) { grid-template-columns: 24px minmax(0, 1fr) 38px; gap: 8px; }
  .insights-redesign :global(.rank-track) { height: 5px; }
  .insights-redesign :global(.market-pagination) { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .insights-redesign :global(.market-dialog-list) { max-height: min(60vh, 620px); overflow: auto; }
  .insights-redesign .insights-updated { margin: 0; padding: 3px 2px 0; color: var(--mx-muted); font-size: 10px; text-align: right; }
  @media (max-width: 1050px) { .insight-overview-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 820px) {
    .insights-card-grid--two { grid-template-columns: minmax(0, 1fr); }
    .insights-redesign :global(.insight-chart-grid), .insights-redesign :global(.insight-two-column) { grid-template-columns: minmax(0, 1fr); }
    .insights-redesign :global(.ui-page-header) { align-items: flex-start; flex-direction: column; }
    .insights-redesign :global(.ui-page-actions) { width: 100%; }
    .insights-redesign :global(.ui-page-actions a) { flex: 1 1 auto; }
    .insights-section-heading { align-items: flex-start; flex-direction: column; }
  }
  @media (max-width: 560px) {
    .insights-redesign { width: calc(100% - 28px); padding-top: 22px; gap: 19px; }
    .insight-overview-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .insights-redesign :global(.ui-card) { border-radius: 13px; }
    .insights-redesign :global(.insight-metric-grid) { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
    .insights-redesign :global(.insight-metric) { padding: 10px; }
    .insights-redesign :global(.insight-metric .metric-number) { font-size: 20px; }
    .insights-section-nav { top: 64px; gap: 2px; }
    .insights-section-nav a { min-height: 44px; padding-inline: 9px; font-size: 11px; }
    .insights-section { scroll-margin-top: 116px; }
    .insights-redesign :global(.trend-row-metrics) { justify-content: flex-start; }
    .insights-redesign :global(.trend-role-row) { align-items: flex-start; flex-direction: column; }
    .insights-redesign :global(.compact-job-row) { align-items: flex-start; }
    .insights-redesign :global(.niche-job-grid) { grid-template-columns: minmax(0, 1fr); }
  }
</style>