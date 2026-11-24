<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import { invalidateAll } from '$app/navigation';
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
  let confirmingSkill = '';
  let skillConfirmError = '';
  let skillConfirmNotice = '';
  async function confirmRepeatedSkill(skill:string){
    confirmingSkill=skill; skillConfirmError=''; skillConfirmNotice='';
    try{
      const response=await fetch('/api/profile/confirm-skill',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({skill})});
      const result=await response.json() as {ok?:boolean;error?:string;alreadyConfirmed?:boolean};
      if(!response.ok||!result.ok) throw new Error(result.error ?? 'Skill could not be confirmed.');
      skillConfirmNotice='Confirmed “'+skill+'” in your profile. Matching is being refreshed.';
      await invalidateAll();
    }catch(error){skillConfirmError=error instanceof Error?error.message:'Skill could not be confirmed.';}
    finally{confirmingSkill='';}
  }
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
      <div><h2>Requirements appearing across saved jobs</h2><p class="fine-print">Repeated requirements that are not found in your confirmed profile text. This is a profile-document gap indicator, not proof that you lack the skill or experience.</p></div>
      <Badge tone="info">{localAiInsights.savedJobCount} saved jobs checked</Badge>
    </div>
    {#if localAiInsights.gaps.length}
      <div class="trend-role-list">
        {#each localAiInsights.gaps as gap}
          <div class="trend-role-row">
            <div><strong>{gap.requirement}</strong><p class="fine-print">{gap.category.replaceAll("-", " ")} · appears in {gap.savedJobCount} saved jobs</p><p class="fine-print">{gap.jobs.map(job => job.employerName + " · " + job.title).join(" / ")}</p></div>
            <div class="trend-row-metrics">
              {#each gap.jobs.slice(0, 3) as job}<a class="secondary" href={"/tailor/" + job.id}>Review job evidence</a>{/each}
              {#if ['skill','skills','techStack'].includes(gap.category) && gap.savedJobCount >= 2}
                <button class="secondary" type="button" onclick={() => confirmRepeatedSkill(gap.requirement)} disabled={Boolean(confirmingSkill) || !data.hasConfirmedProfile}>{confirmingSkill === gap.requirement ? 'Confirming…' : 'Confirm skill'}</button>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    {:else}<p class="empty-hint">No repeated profile-document gaps were found across saved jobs yet.</p>{/if}
    <p class="fine-print">Review and confirm relevant experience in <a href="/resumes">your resume profile</a>, or explore <a href="/career-finder">career guides</a>. Maxer will not add a qualification from a missing keyword.</p>
    {#if skillConfirmNotice}<p class="notice" role="status">{skillConfirmNotice}</p>{/if}
    {#if skillConfirmError}<p class="error" role="alert">{skillConfirmError}</p>{/if}
  </Card>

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
      <div class="insight-metric"><span class="metric-label">Semantic weight</span><strong class="metric-number">{recommendationModel.semanticCalibration.weightPercent.toFixed(1)}%</strong><span class="fine-print">{recommendationModel.semanticCalibration.ready ? "Feedback-calibrated" : "Default weight retained"}</span></div>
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

  <DisclosureSection id="insights-occupational-forecast" title="Advanced insights" summary={data.marketData?.kind === 'world-bank' ? 'Global and country labor indicators' : 'Occupation projections and methodology'} tier="advanced" description="National employment statistics and projections are not live vacancy counts.">
    {#if data.marketData?.kind === 'bls'}
      <section class="projection-section">
        <div class="projection-heading"><div><p class="eyebrow">U.S. NATIONAL OCCUPATIONAL FORECAST</p><h2>Roles projected to grow, 2025–2035</h2><p class="fine-print">BLS projections · published {new Date(data.marketData.projectionsPublishedAt).toLocaleDateString()}</p></div><Badge tone="info">BLS · U.S.</Badge></div>
        <div class="projection-grid">
          <Card padding="lg"><div class="projection-subheading"><div><h3>Fastest percentage growth</h3><p class="fine-print">Detailed occupations ranked by projected percentage employment growth.</p></div><a href={data.marketData.projectionsSourceUrl} target="_blank" rel="noopener noreferrer">BLS table</a></div>
            <div class="projection-list">{#each data.marketData.fastestGrowing.slice(0,15) as occupation,index}
              <article class="projection-row"><span class="projection-rank">{index+1}</span><div class="projection-main"><strong>{occupation.title}</strong><small>SOC {occupation.soc} · {occupation.medianAnnualWage === null ? 'Median wage unavailable' : '$'+occupation.medianAnnualWage.toLocaleString()+' median annual wage (2025)'}</small></div><div class="projection-stat"><strong>+{occupation.growthPercent?.toFixed(1)}%</strong><small>{formatEmployment(occupation.employmentChange)} jobs</small></div></article>
            {/each}</div>
            <button class="secondary" type="button" onclick={() => openMarketList('growth')}>Browse all growth occupations</button>
          </Card>
          <Card padding="lg"><div class="projection-subheading"><div><h3>Largest projected job gains</h3><p class="fine-print">Occupations expected to add the most jobs in total.</p></div><a href={data.marketData.projectionsSourceUrl} target="_blank" rel="noopener noreferrer">BLS table</a></div>
            <div class="projection-list">{#each data.marketData.largestGains.slice(0,15) as occupation,index}
              <article class="projection-row"><span class="projection-rank">{index+1}</span><div class="projection-main"><strong>{occupation.title}</strong><small>SOC {occupation.soc} · {occupation.medianAnnualWage === null ? 'Median wage unavailable' : '$'+occupation.medianAnnualWage.toLocaleString()+' median annual wage (2025)'}</small></div><div class="projection-stat"><strong>{formatEmployment(occupation.employmentChange)}</strong><small>+{occupation.growthPercent?.toFixed(1)}%</small></div></article>
            {/each}</div>
            <button class="secondary" type="button" onclick={() => openMarketList('gains')}>Browse all projected gains</button>
          </Card>
          <Card padding="lg">
            <div class="projection-subheading">
              <div><h3>Most annual openings</h3><p class="fine-print">Annual average openings include both growth and replacement demand.</p></div>
              <a href={data.marketData.projectionsSourceUrl} target="_blank" rel="noopener noreferrer">BLS table</a>
            </div>
            <div class="projection-list">
              {#each data.marketData.mostOpenings.slice(0, 15) as occupation, index}
                <article class="projection-row">
                  <span class="projection-rank">{index + 1}</span>
                  <div class="projection-main"><strong>{occupation.title}</strong><small>SOC {occupation.soc} · {formatWage(occupation.medianAnnualWage)}</small></div>
                  <div class="projection-stat"><strong>{formatEmployment(occupation.annualOpenings)}</strong><small>openings / year</small></div>
                </article>
              {/each}
            </div>
            <button class="secondary" type="button" onclick={() => openMarketList('openings')}>Browse all annual openings</button>
          </Card>
        </div>
        <p class="fine-print">The refresh interval controls when Maxer rechecks BLS. Employment period: {data.marketData.employmentReferencePeriod}. Last fetched {new Date(data.marketData.fetchedAt).toLocaleString()}{data.marketData.stale ? ' · showing saved data after a refresh issue.' : ''}.</p>
        <Card padding="lg" className="outlook-disclaimer"><h3>How to interpret this forecast</h3><p>Annual openings include replacement demand as well as net growth. The projections are not live advertised vacancies.</p><p class="fine-print">Employment counts and wages use BLS May 2025 OEWS. Projected growth and openings use the BLS 2025–2035 projections.</p><a href="https://www.bls.gov/emp/documentation/data-overview.htm" target="_blank" rel="noopener noreferrer">BLS projections methodology</a> · <a href="https://www.bls.gov/oes/" target="_blank" rel="noopener noreferrer">BLS OEWS</a></Card>
      </section>
    {:else if data.marketData?.kind === 'world-bank'}
      <Card padding="lg">
        <h2>{data.marketData.countryName} labor-market indicators</h2>
        <p>{data.marketData.referenceNote}</p>
        <p class="fine-print">The World Bank / ILO series provide cross-country context. They do not provide occupation-specific 10-year growth projections. Use BLS for U.S. occupation forecasts or review the selected country's official statistics office for occupation-level projections.</p>
        <a href={data.marketData.sourceUrl} target="_blank" rel="noopener noreferrer">World Bank indicator source</a>
      </Card>
    {:else}
      <Card padding="lg"><h2>National labor-market data</h2><p class="empty-hint">Choose a source in Preferences to load official projections or international indicators.</p></Card>
    {/if}
  </DisclosureSection>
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
</main>