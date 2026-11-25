<script lang="ts">
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import {
    CAREER_EDUCATION_OPTIONS,
    CAREER_INTERESTS,
    CAREER_PRIORITY_OPTIONS,
    CAREER_QUESTION_COUNT,
    CAREER_TOTAL_QUESTION_COUNT,
    CAREER_QUESTION_GROUPS,
    CAREER_VALUE_QUESTIONS,
    CAREER_WORK_VALUES,
    CAREER_RATING_LABELS,
    CAREER_IMPORTANCE_LABELS,
    CAREER_TRAINING_OPTIONS,
    type CareerAssessmentAnswers,
    type CareerEducationLevel,
    type CareerPriority,
    type CareerTrainingCommitment
  } from '#lib/career-assessment.js';
  import type { PageData } from './$types.js';

  export let data: PageData;

  let assessment = data.assessment;
  let assessments = data.assessments;
  let started = false;
  let step = 0;
  let editingAssessmentId: string | null = null;
  let ratings: Record<string, number> = {};
  let workValueRatings: Record<string, number> = {};
  let historyNotice = '';
  let descriptionPrompt = '';
  let describeLoading = false;
  let describeError = '';
  let describeMethod = 'local-keyword-and-task-matching';
  let describedMatches: Array<{
    soc: string; title: string; matchScore: number; description: string;
    matchedTerms: string[]; reasons: string[]; avoidConflicts: string[]; aiReason?: string; medianAnnualWage: number | null;
    annualMeanWage: number | null; growthPercent: number | null; annualOpenings: number | null;
    typicalEducation: string | null; sampleTask: string | null;
  }> = [];
  let educationLevel: CareerEducationLevel = 'high-school';
  let trainingCommitment: CareerTrainingCommitment = 'open';
  let minimumAnnualPay = 0;
  let priority: CareerPriority = 'interest';
  let saving = false;
  let errorMessage = '';
  $: currentGroup = CAREER_QUESTION_GROUPS[Math.min(step, CAREER_QUESTION_GROUPS.length - 1)]!;
  $: answeredCount = Object.keys(ratings).length;
  $: answeredValueCount = Object.keys(workValueRatings).length;
  $: answeredTotal = answeredCount + answeredValueCount;
  $: payTargetValid = priority !== 'pay' || (Number.isFinite(Number(minimumAnnualPay)) && Number(minimumAnnualPay) > 0);
  $: currentStepComplete = step < 6
    ? currentGroup.questions.every((question) => ratings[question.id] !== undefined)
    : step === 6
      ? CAREER_WORK_VALUES.every((value) => workValueRatings[value.code] !== undefined)
      : answeredCount === CAREER_QUESTION_COUNT && answeredValueCount === CAREER_WORK_VALUES.length;

  function chooseRating(questionId: string, rating: number) {
    ratings = { ...ratings, [questionId]: rating };
  }

  function chooseWorkValue(code: string, rating: number) {
    workValueRatings = { ...workValueRatings, [code]: rating };
  }

  function beginAssessment(source: typeof assessment = assessment, editing = false) {
    ratings = source ? { ...source.answers.ratings } : {};
    workValueRatings = source?.answers.workValues ? { ...source.answers.workValues } : {};
    if (source) {
      educationLevel = source.answers.educationLevel;
      trainingCommitment = source.answers.trainingCommitment;
      minimumAnnualPay = source.answers.minimumAnnualPay;
      priority = source.answers.priority;
    } else {
      educationLevel = 'high-school';
      trainingCommitment = 'open';
      minimumAnnualPay = 0;
      priority = 'interest';
    }
    editingAssessmentId = editing && source ? source.id : null;
    step = 0;
    started = true;
    errorMessage = '';
  }

  function viewAssessment(item: typeof assessment) {
    if (!item) return;
    assessment = item;
    started = false;
    editingAssessmentId = null;
    historyNotice = 'Viewing assessment from ' + new Date(item.createdAt).toLocaleString() + '.';
  }

  async function deleteAssessment(id: string) {
    if (!window.confirm('Delete this career assessment and its saved results? This cannot be undone.')) return;
    historyNotice = '';
    try {
      const response = await fetch('/api/career-assessments/' + encodeURIComponent(id), { method: 'DELETE' });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? 'Assessment could not be deleted.');
      assessments = assessments.filter((item) => item.id !== id);
      if (assessment?.id === id) assessment = assessments[0] ?? null;
      if (editingAssessmentId === id) {
        editingAssessmentId = null;
        started = false;
      }
      historyNotice = 'Assessment deleted.';
    } catch (error) {
      historyNotice = error instanceof Error ? error.message : 'Assessment could not be deleted.';
    }
  }

  function catalogPageUrl(page: number, includeJobFilters = true) {
    const params = new URLSearchParams();
    const filters = data.catalogFilters;
    if (filters.query) params.set('q', filters.query);
    if (filters.category) params.set('group', filters.category);
    if (filters.minimumAnnualPay) params.set('pay', String(filters.minimumAnnualPay));
    if (filters.minimumGrowth !== null) params.set('growth', String(filters.minimumGrowth));
    if (filters.maximumEducation !== null) params.set('education', String(filters.maximumEducation));
    if (filters.sort !== 'title') params.set('sort', filters.sort);
    if (includeJobFilters) {
      const jobs = data.jobFilters;
      if (jobs.query) params.set('jobQ', jobs.query);
      if (jobs.location) params.set('jobLocation', jobs.location);
      if (jobs.employmentType) params.set('jobType', jobs.employmentType);
      if (jobs.workArrangement) params.set('jobWork', jobs.workArrangement);
      if (jobs.postedWithinDays !== null) params.set('jobPosted', String(jobs.postedWithinDays));
      if (jobs.sort !== 'relevance') params.set('jobSort', jobs.sort);
      if (jobs.minScore) params.set('jobScore', String(jobs.minScore));
      if (jobs.hasDescription) params.set('jobDescription', '1');
    }
    params.set('page', String(page));
    return '/career-finder?' + params.toString();
  }

  function jobPageUrl(page: number) {
    const params = new URLSearchParams();
    const catalog = data.catalogFilters;
    if (catalog.query) params.set('q', catalog.query);
    if (catalog.category) params.set('group', catalog.category);
    if (catalog.minimumAnnualPay) params.set('pay', String(catalog.minimumAnnualPay));
    if (catalog.minimumGrowth !== null) params.set('growth', String(catalog.minimumGrowth));
    if (catalog.maximumEducation !== null) params.set('education', String(catalog.maximumEducation));
    if (catalog.sort !== 'title') params.set('sort', catalog.sort);
    const jobs = data.jobFilters;
    if (jobs.query) params.set('jobQ', jobs.query);
    if (jobs.location) params.set('jobLocation', jobs.location);
    if (jobs.employmentType) params.set('jobType', jobs.employmentType);
    if (jobs.workArrangement) params.set('jobWork', jobs.workArrangement);
    if (jobs.postedWithinDays !== null) params.set('jobPosted', String(jobs.postedWithinDays));
    if (jobs.sort !== 'relevance') params.set('jobSort', jobs.sort);
    if (jobs.minScore) params.set('jobScore', String(jobs.minScore));
    if (jobs.hasDescription) params.set('jobDescription', '1');
    params.set('jobPage', String(page));
    return '/career-finder?' + params.toString();
  }

  async function runDescribeSearch() {
    if (descriptionPrompt.trim().length < 20 || describeLoading) return;
    describeLoading = true;
    describeError = '';
    describedMatches = [];
    try {
      const response = await fetch('/api/career-search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ description: descriptionPrompt.trim() })
      });
      const payload = await response.json() as { matches?: typeof describedMatches; method?: string; error?: string };
      if (!response.ok || !payload.matches) throw new Error(payload.error ?? 'Career matching failed.');
      describedMatches = payload.matches;
      describeMethod = payload.method ?? 'local-keyword-and-task-matching';
      if (!describedMatches.length) describeError = 'No strong matches were found. Try describing the tasks, environment, and impact you want in different words.';
    } catch (error) {
      describeError = error instanceof Error ? error.message : 'Career matching failed.';
    } finally {
      describeLoading = false;
    }
  }

  function nextStep() {
    if (!currentStepComplete) return;
    step = Math.min(CAREER_QUESTION_GROUPS.length + 1, step + 1);
    errorMessage = '';
  }

  function previousStep() {
    step = Math.max(0, step - 1);
    errorMessage = '';
  }

  async function submitAssessment() {
    if (answeredCount !== CAREER_QUESTION_COUNT || answeredValueCount !== CAREER_WORK_VALUES.length || saving) return;
    const answers: CareerAssessmentAnswers = {
      ratings,
      workValues: Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, workValueRatings[value.code]!])) as NonNullable<CareerAssessmentAnswers['workValues']>,
      educationLevel,
      trainingCommitment,
      minimumAnnualPay: Math.max(0, Math.min(400000, Math.round(Number(minimumAnnualPay) || 0))),
      priority
    };
    saving = true;
    errorMessage = '';
    try {
      const response = await fetch(editingAssessmentId
        ? '/api/career-assessments/' + encodeURIComponent(editingAssessmentId)
        : '/api/career-assessments', {
        method: editingAssessmentId ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(answers)
      });
      const payload = await response.json() as { assessment?: typeof assessment; error?: string };
      if (!response.ok || !payload.assessment) throw new Error(payload.error ?? 'Your assessment could not be saved.');
      assessment = payload.assessment;
      assessments = [payload.assessment, ...assessments.filter((item) => item.id !== payload.assessment!.id)]
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
      editingAssessmentId = null;
      started = false;
      step = 0;
      historyNotice = 'Assessment saved to your history.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Your assessment could not be saved.';
    } finally {
      saving = false;
    }
  }

  function formatPay(value: number | null) {
    return value === null ? 'Not available' : new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
  }

  function formatJobPay(job: PageData['jobResults']['jobs'][number]) {
    if (job.payMinCents === null && job.payMaxCents === null) return 'Pay not disclosed';
    const candidateCurrency = (job.currency || 'USD').toUpperCase();
    const currency = /^[A-Z]{3}$/.test(candidateCurrency) ? candidateCurrency : 'USD';
    const format = (value: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value / 100);
    const low = job.payMinCents === null ? null : format(job.payMinCents);
    const high = job.payMaxCents === null ? null : format(job.payMaxCents);
    const range = low && high && low !== high ? low + '–' + high : low ?? high ?? 'Pay not disclosed';
    return range + (job.payPeriod ? ' / ' + job.payPeriod.replaceAll('_', ' ') : '');
  }
</script>

<svelte:head>
  <title>Find My Career · Maxer</title>
  <meta name="description" content="Explore career paths matched to your interests, education plans, and priorities." />
</svelte:head>

<main class="content standalone career-finder-page">
  <PageHeader eyebrow="CAREER DISCOVERY" title="Find My Career" description="Explore occupations, compare real job requirements and market data, and find paths that fit your interests and work values." />

  <section class="career-hub-panel">
    <div class="career-hub-heading">
      <div><Badge tone="info">Career library</Badge><h2>Explore occupations</h2><p>Search the occupation database and compare real work, national pay, education, training, and projected demand.</p></div>
      <span class="career-hub-count">{data.catalog.total.toLocaleString()} occupations</span>
    </div>
    <form class="career-catalog-filters" method="GET" action="/career-finder">
      <input type="hidden" name="jobQ" value={data.jobFilters.query} />
      <input type="hidden" name="jobLocation" value={data.jobFilters.location} />
      <input type="hidden" name="jobType" value={data.jobFilters.employmentType} />
      <input type="hidden" name="jobWork" value={data.jobFilters.workArrangement} />
      {#if data.jobFilters.postedWithinDays !== null}<input type="hidden" name="jobPosted" value={data.jobFilters.postedWithinDays} />{/if}
      {#if data.jobFilters.sort !== 'relevance'}<input type="hidden" name="jobSort" value={data.jobFilters.sort} />{/if}
      {#if data.jobFilters.minScore}<input type="hidden" name="jobScore" value={data.jobFilters.minScore} />{/if}
      {#if data.jobFilters.hasDescription}<input type="hidden" name="jobDescription" value="1" />{/if}
      <label class="career-catalog-query"><span>Search job titles and duties</span><input name="q" value={data.catalogFilters.query} maxlength="100" placeholder="e.g. repair equipment, analyze data, help patients" /></label>
      <label><span>Career area</span><select name="group" value={data.catalogFilters.category}><option value="">All career areas</option>{#each data.careerCategories as category (category.value)}<option value={category.value}>{category.label}</option>{/each}</select></label>
      <label><span>Minimum median pay</span><select name="pay" value={String(data.catalogFilters.minimumAnnualPay)}><option value="0">Any pay</option><option value="30000">$30,000+</option><option value="40000">$40,000+</option><option value="50000">$50,000+</option><option value="60000">$60,000+</option><option value="75000">$75,000+</option><option value="100000">$100,000+</option></select></label>
      <label><span>Minimum projected growth</span><select name="growth" value={data.catalogFilters.minimumGrowth === null ? '' : String(data.catalogFilters.minimumGrowth)}><option value="">Any outlook</option><option value="0">0% or higher</option><option value="5">5% or higher</option><option value="10">10% or higher</option><option value="20">20% or higher</option></select></label>
      <label><span>Typical education</span><select name="education" value={data.catalogFilters.maximumEducation === null ? '' : String(data.catalogFilters.maximumEducation)}><option value="">Any education level</option><option value="0">No formal credential</option><option value="1">High school / GED or below</option><option value="2">Certificate / nondegree or below</option><option value="3">Associate degree or below</option><option value="4">Bachelor’s degree or below</option><option value="5">Master’s degree or below</option><option value="6">Doctoral / professional degree</option></select></label>
      <label><span>Sort by</span><select name="sort" value={data.catalogFilters.sort}><option value="title">Occupation name</option><option value="pay">Highest median pay</option><option value="growth">Highest projected growth</option><option value="openings">Most annual openings</option></select></label>
      <div class="career-catalog-actions"><button class="primary" type="submit">Search careers</button><a class="text-link" href="/career-finder">Clear filters</a></div>
    </form>
    <div class="career-catalog-results">
      {#each data.catalog.careers as career (career.soc)}
        <article class="career-catalog-card">
          <div class="career-catalog-card-top"><Badge>{career.category}</Badge><span class="career-soc">{career.soc}</span></div>
          <a class="career-catalog-title" href={'/career-finder/' + career.soc}>{career.title}</a>
          <p>{career.description || 'Explore the occupation guide for typical duties and entry paths.'}</p>
          {#if career.sampleTask}<p class="career-sample-task"><strong>Example work:</strong> {career.sampleTask}</p>{/if}
          <div class="career-catalog-metrics">
            <span><strong>{formatPay(career.medianAnnualWage)}</strong><small>Median annual pay</small></span>
            <span><strong>{career.annualMeanWage === null ? '—' : formatPay(career.annualMeanWage)}</strong><small>Average annual pay</small></span>
            <span><strong>{career.growthPercent === null ? '—' : (career.growthPercent > 0 ? '+' : '') + career.growthPercent.toFixed(1) + '%'}</strong><small>Projected growth</small></span>
            <span><strong>{career.annualOpenings === null ? '—' : career.annualOpenings.toLocaleString()}</strong><small>Annual openings</small></span>
            <span class="career-catalog-education"><strong>{career.typicalEducation ?? 'Not available'}</strong><small>Typical entry education</small></span>
          </div>
          <div class="career-catalog-links"><a href={'/career-finder/' + career.soc}>Career guide</a><a href={'/?q=' + encodeURIComponent(career.title)}>Search current jobs</a></div>
        </article>
      {/each}
      {#if !data.catalog.careers.length}<p class="career-empty">No occupations match these filters. Broaden the pay, growth, or education requirements.</p>{/if}
    </div>
    <div class="career-catalog-pagination"><span>Page {data.catalog.page} of {data.catalog.pageCount} · {data.catalog.total.toLocaleString()} results</span><div>{#if data.catalog.page > 1}<a href={catalogPageUrl(data.catalog.page - 1)}>Previous</a>{/if}{#if data.catalog.page < data.catalog.pageCount}<a href={catalogPageUrl(data.catalog.page + 1)}>Next</a>{/if}</div></div>
  </section>

  <section class="career-hub-panel">
    <div class="career-hub-heading">
      <div><Badge tone="info">Indexed job search</Badge><h2>Search indexed job openings</h2><p>Search the job postings already indexed by your configured sources. Open each posting to inspect the full description, compensation, schedule, location, and employer details.</p></div>
      <span class="career-hub-count">{data.jobResults.total.toLocaleString()} indexed jobs</span>
    </div>
    <form class="career-catalog-filters career-job-filters" method="GET" action="/career-finder">
      <input type="hidden" name="q" value={data.catalogFilters.query} />
      <input type="hidden" name="group" value={data.catalogFilters.category} />
      <input type="hidden" name="pay" value={data.catalogFilters.minimumAnnualPay} />
      {#if data.catalogFilters.minimumGrowth !== null}<input type="hidden" name="growth" value={data.catalogFilters.minimumGrowth} />{/if}
      {#if data.catalogFilters.maximumEducation !== null}<input type="hidden" name="education" value={data.catalogFilters.maximumEducation} />{/if}
      <input type="hidden" name="sort" value={data.catalogFilters.sort} />
      <label class="career-catalog-query"><span>Job title, employer, or skills</span><input name="jobQ" value={data.jobFilters.query} maxlength="120" placeholder="e.g. junior IT support, apprentice electrician" /></label>
      <label><span>Location</span><input name="jobLocation" value={data.jobFilters.location} maxlength="100" placeholder="City, state, or remote" /></label>
      <label><span>Employment type</span><select name="jobType" value={data.jobFilters.employmentType}><option value="">Any type</option><option value="fulltime">Full-time</option><option value="parttime">Part-time</option><option value="internship">Internship</option><option value="contract">Contract</option><option value="temporary">Temporary</option></select></label>
      <label><span>Work arrangement</span><select name="jobWork" value={data.jobFilters.workArrangement}><option value="">Any arrangement</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">On-site</option></select></label>
      <label><span>Posted within</span><select name="jobPosted" value={data.jobFilters.postedWithinDays === null ? '' : String(data.jobFilters.postedWithinDays)}><option value="">Any date</option><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option><option value="90">90 days</option></select></label>
      <label><span>Minimum recommendation score</span><select name="jobScore" value={String(data.jobFilters.minScore ?? 0)}><option value="0">Any score</option><option value="40">40% or higher</option><option value="60">60% or higher</option><option value="75">75% or higher</option><option value="90">90% or higher</option></select></label>
      <label class="career-job-description-filter"><input type="checkbox" name="jobDescription" value="1" checked={data.jobFilters.hasDescription} /><span>Only listings with descriptions</span></label>
      <label><span>Sort openings</span><select name="jobSort" value={data.jobFilters.sort}><option value="relevance">Best match</option><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="company">Employer</option><option value="recently_seen">Recently seen</option></select></label>
      <div class="career-catalog-actions"><button class="primary" type="submit">Search job openings</button><a class="text-link" href={catalogPageUrl(1, false)}>Clear job filters</a></div>
    </form>
    {#if data.jobResults.jobs.length}
      <div class="career-live-job-list">
        {#each data.jobResults.jobs as job (job.id)}
          <article class="career-live-job-card">
            <div class="career-live-job-heading">
              <div><a href={'/?q=' + encodeURIComponent(job.title)} class="career-live-job-title">{job.title}</a><strong>{job.employerName}</strong><span>{[job.locationText, job.workArrangement?.replaceAll('_',' '), job.employmentType?.replaceAll('_',' ')].filter(Boolean).join(' · ') || 'Location and work arrangement not specified'}</span></div>
              <Badge tone={job.status === 'active' ? 'success' : 'warning'}>{job.status}</Badge>
            </div>
            <div class="career-live-job-meta">
              <strong>{formatJobPay(job)}</strong>
              <span>{job.postedAt ? 'Posted ' + new Date(job.postedAt).toLocaleDateString() : 'Posting date unavailable'}</span>
              <span>{job.lastVerifiedAt ? 'Verified ' + new Date(job.lastVerifiedAt).toLocaleDateString() : 'Verification date unavailable'}</span>
              {#if job.repostCount}<span>Reposted {job.repostCount} times</span>{/if}
              {#if job.qualityScore !== undefined && job.qualityScore !== null}<span>{job.qualityScore}% listing quality</span>{/if}
            </div>
            <p>{job.descriptionText?.trim() ? job.descriptionText.trim().slice(0, 420) + (job.descriptionText.trim().length > 420 ? '…' : '') : 'The source did not provide a job description. Open the listing to review the employer’s current details.'}</p>
            <details class="career-live-job-details">
              <summary>Full description and posting details</summary>
              <div class="career-live-job-full-description">{job.descriptionText?.trim() || 'The source did not provide a full job description.'}</div>
              <dl>
                <div><dt>Employer</dt><dd>{job.employerName}</dd></div>
                <div><dt>Location</dt><dd>{job.locationText || 'Not specified'}</dd></div>
                <div><dt>Employment</dt><dd>{job.employmentType?.replaceAll('_', ' ') || 'Not specified'}</dd></div>
                <div><dt>Work arrangement</dt><dd>{job.workArrangement?.replaceAll('_', ' ') || 'Not specified'}</dd></div>
                <div><dt>First found</dt><dd>{new Date(job.firstSeenAt).toLocaleDateString()}</dd></div>
                <div><dt>Last seen</dt><dd>{new Date(job.lastSeenAt).toLocaleDateString()}</dd></div>
                {#if job.sourceNames}<div><dt>Posting sources</dt><dd>{job.sourceNames}</dd></div>{/if}
                {#if job.sourceAssurance}<div><dt>Source assurance</dt><dd>{job.sourceAssurance.replaceAll('_', ' ')}</dd></div>{/if}
              </dl>
            </details>
            <div class="career-live-job-actions">
              {#if job.applyUrl || job.sourceUrl}
                <a href={job.applyUrl ?? job.sourceUrl ?? '#'} target="_blank" rel="noopener noreferrer">Open employer listing</a>
              {/if}
              <a href={'/?q=' + encodeURIComponent(job.title)}>See in job search</a>
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <p class="career-empty">No indexed postings match those filters. Check that job sources are configured and the worker has run, or broaden the search.</p>
    {/if}
    {#if data.jobResults.total > data.jobResults.pageSize}
      <div class="career-catalog-pagination">
        <span>Page {data.jobResults.page} of {data.jobResults.pageCount} · {data.jobResults.total.toLocaleString()} openings</span>
        <div>
          {#if data.jobResults.page > 1}<a href={jobPageUrl(data.jobResults.page - 1)}>Previous</a>{/if}
          {#if data.jobResults.page < data.jobResults.pageCount}<a href={jobPageUrl(data.jobResults.page + 1)}>Next</a>{/if}
        </div>
      </div>
    {/if}
  </section>

  <section class="career-hub-panel">
    <div class="career-hub-heading"><div><Badge tone="info">Describe mode · built in</Badge><h2>Describe the work you want</h2><p>Explain the tasks, environment, people, and outcomes you want, including work you prefer to avoid. Maxer compares your description with O*NET occupation titles, summaries, and task statements, and flags detected conflicts. Matching runs locally without a cloud AI service.</p></div></div>
    <label class="career-describe-input"><span>What would a good workday look like for you?</span><textarea bind:value={descriptionPrompt} maxlength="1200" rows="4" placeholder="Example: I want hands-on technical work where I solve problems, repair or configure equipment, work with a small team, and keep learning. I would rather not spend all day selling or doing repetitive paperwork."></textarea></label>
    <div class="career-describe-actions"><span class="fine-print">{descriptionPrompt.length}/1,200 characters · Use at least 20 characters</span><button class="primary" type="button" disabled={descriptionPrompt.trim().length < 20 || describeLoading} onclick={runDescribeSearch}>{describeLoading ? 'Matching occupations…' : 'Find careers from my description'}</button></div>
    {#if describeError}<p class="career-error" role="status">{describeError}</p>{/if}
    {#if describedMatches.length}
      <p class="fine-print">{describeMethod === 'local-ai-reranking' ? 'Local AI reranking · Your description stays on this device. Scores are model relevance estimates, not probabilities of job satisfaction or success.' : 'Built-in O*NET title, description, synonym, and task matching · Scores show text overlap, not a probability of job satisfaction or success.'}</p>
      <div class="career-description-results">
        {#each describedMatches as match (match.soc)}
          <article class="career-description-card">
            <div class="career-description-title"><a href={'/career-finder/' + match.soc}>{match.title}</a><Badge>{match.matchScore}% text match</Badge></div>
            <p>{match.aiReason ?? match.description}</p>
            {#if match.sampleTask}<p><strong>Example task:</strong> {match.sampleTask}</p>{/if}
            <div class="career-description-meta"><span>{formatPay(match.medianAnnualWage)} median</span><span>{match.annualMeanWage === null ? 'Average unavailable' : formatPay(match.annualMeanWage) + ' average'}</span><span>{match.growthPercent === null ? 'Outlook unavailable' : (match.growthPercent > 0 ? '+' : '') + match.growthPercent.toFixed(1) + '% growth'}</span><span>{match.annualOpenings === null ? 'Openings unavailable' : match.annualOpenings.toLocaleString() + ' annual openings'}</span><span>{match.typicalEducation ?? 'Education unavailable'}</span></div>
            {#if match.reasons.length}<ul class="career-description-reasons">{#each match.reasons as reason (reason)}<li>{reason}</li>{/each}</ul>{/if}
            {#if match.avoidConflicts.length}<p class="career-avoid-conflict"><strong>Possible mismatch:</strong> {match.avoidConflicts.join('; ')}</p>{/if}
            <div class="career-evidence-tags">{#each match.matchedTerms as term (term)}<span>{term}</span>{/each}</div>
            <a class="text-link" href={'/?q=' + encodeURIComponent(match.title)}>Search current openings for this career</a>
          </article>
        {/each}
      </div>
    {/if}
  </section>

  <section class="career-history-panel">
    <div class="career-hub-heading"><div><h2>Assessment history</h2><p>Each completed test is saved separately. Open older results, edit answers and recalculate, or delete an entry.</p></div><div class="career-history-heading-actions"><span class="career-hub-count">{assessments.length} saved</span><button type="button" class="secondary" onclick={() => beginAssessment(null, false)}>New assessment</button></div></div>
    {#if historyNotice}<p class="career-history-notice" role="status">{historyNotice}</p>{/if}
    {#if assessments.length}
      <div class="career-history-list">
        {#each assessments as item (item.id)}
          <article class:active={assessment?.id === item.id} class="career-history-item">
            <div><strong>{new Date(item.createdAt).toLocaleString()}</strong><small>{item.matches.length} ranked careers · {item.answers.priority.replace('-', ' ')} priority{item.updatedAt !== item.createdAt ? ' · edited ' + new Date(item.updatedAt).toLocaleDateString() : ''}</small></div>
            <div class="career-history-actions"><button type="button" class="secondary" onclick={() => viewAssessment(item)}>View</button><button type="button" class="secondary" onclick={() => beginAssessment(item, true)}>Edit answers</button><button type="button" class="danger-quiet" onclick={() => deleteAssessment(item.id)}>Delete</button></div>
          </article>
        {/each}
      </div>
    {:else}
      <p class="career-empty">No assessments saved yet. Take the questionnaire to create your first result.</p>
    {/if}
  </section>

  {#if !data.dataStatus.ready}
    <Card padding="lg">
      <div class="career-status">
        <div>
          <Badge tone="warning">Career data syncing</Badge>
          <h2>Preparing career profiles</h2>
          <p>Maxer is importing official occupation-interest profiles and task descriptions. Start the Maxer worker and return when the data sync is complete.</p>
          <p class="fine-print">{data.dataStatus.occupations.toLocaleString()} occupations · {data.dataStatus.interestProfiles.toLocaleString()} interest ratings · {data.dataStatus.tasks.toLocaleString()} task statements · {data.dataStatus.workValueRows.toLocaleString()} work-value ratings</p>
        </div>
      </div>
    </Card>
  {:else if started}
    <Card padding="lg">
      <div class="career-assessment-heading">
        <div>
          <p class="eyebrow">STEP {step + 1} OF 8</p>
          <h2>{step < 6 ? currentGroup.title : step === 6 ? 'What matters in your work?' : 'Your education and priorities'}</h2>
          <p>{step < 6 ? 'Rate how appealing each activity sounds. Think about the work itself, not whether you already have the skills.' : step === 6 ? 'Rate how important each work value is to you. These preferences are compared with O*NET occupational work-value profiles.' : 'These details help separate interesting careers from paths that fit your current plans.'}</p>
        </div>
        <strong class="career-progress-count">{Math.min(answeredTotal, CAREER_TOTAL_QUESTION_COUNT)}/{CAREER_TOTAL_QUESTION_COUNT}</strong>
      </div>
      <div class="career-progress-track" role="progressbar" aria-label="Assessment progress" aria-valuemin="0" aria-valuemax="8" aria-valuenow={step + 1}>
        <span style={'width:' + ((step + 1) / 8 * 100) + '%'}></span>
      </div>

      {#if step < 6}
        <p class="career-scale-hint">1 = Not at all · 3 = Not sure · 5 = Very interested</p>
        <div class="career-question-list">
          {#each currentGroup.questions as question (question.id)}
            <fieldset class="career-question">
              <legend>{question.text}</legend>
              <div class="career-rating-options">
                {#each CAREER_RATING_LABELS as label, index (label)}
                  <button type="button" class:chosen={ratings[question.id] === index + 1} aria-pressed={ratings[question.id] === index + 1} aria-label={label + ', ' + (index + 1) + ' out of 5'} onclick={() => chooseRating(question.id, index + 1)}>
                    <span class="rating-value">{index + 1}</span>
                    <span>{label}</span>
                  </button>
                {/each}
              </div>
            </fieldset>
          {/each}
        </div>
      {:else if step === 6}
        <p class="career-scale-hint">1 = Not important · 3 = Somewhat important · 5 = Essential to me</p>
        <div class="career-question-list">
          {#each CAREER_VALUE_QUESTIONS as question (question.id)}
            <fieldset class="career-question">
              <legend>{CAREER_WORK_VALUES.find((value) => value.code === question.code)?.label}: {question.text}</legend>
              <div class="career-rating-options">
                {#each CAREER_IMPORTANCE_LABELS as label, index (label)}
                  <button type="button" class:chosen={workValueRatings[question.id] === index + 1} aria-pressed={workValueRatings[question.id] === index + 1} aria-label={label + ', ' + (index + 1) + ' out of 5'} onclick={() => chooseWorkValue(question.id, index + 1)}>
                    <span class="rating-value">{index + 1}</span><span>{label}</span>
                  </button>
                {/each}
              </div>
            </fieldset>
          {/each}
        </div>
      {:else}
        <div class="career-context-grid">
          <label>
            <strong>What is your highest completed education?</strong>
            <select bind:value={educationLevel}>
              {#each CAREER_EDUCATION_OPTIONS as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
          </label>
          <label>
            <strong>How much additional training would you consider?</strong>
            <select bind:value={trainingCommitment}>
              {#each CAREER_TRAINING_OPTIONS as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
          </label>
          <label>
            <strong>What annual pay would you ideally like to reach?</strong>
            <span class="career-input-prefix"><span>$</span><input type="number" min="0" max="400000" step="1000" bind:value={minimumAnnualPay} /></span>
            <small>{priority === 'pay' ? 'Enter the annual amount you hope to reach so pay can influence the ranking.' : 'Enter 0 if you do not have a salary target yet. This is a preference, not a promise.'}</small>
          </label>
          <label>
            <strong>What matters most in your next career?</strong>
            <select bind:value={priority}>
              {#each CAREER_PRIORITY_OPTIONS as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
          </label>
        </div>
      {/if}

      {#if errorMessage}<p class="career-error" role="alert">{errorMessage}</p>{/if}
      <div class="career-step-actions">
        <button class="secondary" type="button" onclick={step === 0 ? () => started = false : previousStep}>Back</button>
        {#if step < 7}
          <button class="primary" type="button" disabled={!currentStepComplete} onclick={nextStep}>Continue</button>
        {:else}
          <button class="primary" type="button" disabled={answeredCount !== CAREER_QUESTION_COUNT || answeredValueCount !== CAREER_WORK_VALUES.length || !payTargetValid || saving} onclick={submitAssessment}>{saving ? 'Finding career matches…' : editingAssessmentId ? 'Update saved assessment' : 'Find my careers'}</button>
        {/if}
      </div>
      <p class="fine-print career-privacy-note">Your answers stay in this local Maxer database. This assessment includes 24 interest ratings and 6 work-value ratings. {editingAssessmentId ? 'Saving updates this history entry without changing its original date.' : 'Each completed assessment is saved as a separate history entry.'}</p>
    </Card>
  {:else if assessment}
    <section class="career-results-heading">
      <div>
        <Badge tone="success">Assessment complete</Badge>
        <h2>Your career matches</h2>
        <p>Based on {CAREER_QUESTION_COUNT} interest ratings, 6 work-value preferences, your education plans, and the priority you selected.</p>
        <p class="fine-print">Completed {new Date(assessment.createdAt).toLocaleString()}</p>
      </div>
      <button class="secondary" type="button" onclick={() => beginAssessment(assessment, false)}>Retake as a new assessment</button>
    </section>

    <Card padding="lg">
      <h3>Your interest profile</h3>
      <p class="fine-print">These are the average ratings you gave to activities in each interest area.</p>
      <div class="career-interest-bars">
        {#each CAREER_INTERESTS as interest (interest.code)}
          <div class="career-interest-row">
            <div><strong>{interest.label}</strong><span>{assessment.interests[interest.code].toFixed(1)} / 5</span></div>
            <div class="career-interest-track"><span style={'width:' + (assessment.interests[interest.code] / 5 * 100) + '%'}></span></div>
            <small>{interest.description}</small>
          </div>
        {/each}
      </div>
      <div class="career-value-profile">
        <h3>Your work-value priorities</h3>
        <p class="fine-print">These are your stated preferences, not an estimate of how happy you will be in a particular job. O*NET no longer updates this dataset; the archived ratings date from 2008–2020. Treat them as broad historical context, not a current measure of a specific employer or workplace. A dash means this assessment was saved before work-value questions were introduced.</p>
        {#each CAREER_WORK_VALUES as value (value.code)}
          <div class="career-value-row"><span>{value.label}</span><div class="career-interest-track"><span style={'width:' + ((assessment.answers.workValues?.[value.code] ?? 0) / 5 * 100) + '%'}></span></div><strong>{assessment.answers.workValues?.[value.code] ?? '—'}</strong></div>
        {/each}
      </div>
    </Card>

    {#if !data.dataStatus.marketDataAvailable}<p class="fine-print">National BLS labor-market data is not available in the current data cache. Interest-based matches are still available; pay and outlook details will appear after the BLS data refresh.</p>{/if}
    {#if !data.dataStatus.workValueDataAvailable}<p class="fine-print">O*NET work-value data is still syncing. Your work preferences are saved, and work-value match scores will appear after the Maxer worker finishes importing that dataset.</p>{/if}
    <div class="career-match-section-heading">
      <div>
        <h3>Recommended career paths</h3>
        <p class="fine-print">Explore the leading matches first. The full list shows other directions that may also suit you.</p>
      </div>
      <Badge>{assessment.matches.length} matches</Badge>
    </div>
    <div class="career-match-list">
      {#each assessment.matches as match, index (match.soc)}
        <a class="career-match-card" href={'/career-finder/' + match.soc}>
          <div class="career-match-rank">{String(index + 1).padStart(2, '0')}</div>
          <div class="career-match-main">
            <div class="career-match-title-row">
              <h4>{match.title}</h4>
              <Badge tone={match.matchScore >= 80 ? 'success' : 'info'}>{match.matchScore}% match</Badge>
            </div>
            <div class="career-score-track"><span style={'width:' + match.matchScore + '%'}></span></div>
            <div class="career-match-metrics">
              <span>{formatPay(match.medianAnnualWage)} median pay</span>
              <span>{match.growthPercent === null ? 'Outlook unavailable' : (match.growthPercent > 0 ? '+' : '') + match.growthPercent.toFixed(1) + '% projected growth'}</span>
              <span>{match.annualMeanWage === null ? 'Average pay unavailable' : formatPay(match.annualMeanWage) + ' average'}</span>
              <span>{match.annualOpenings === null ? 'Openings unavailable' : match.annualOpenings.toLocaleString() + ' annual openings'}</span>
              <span>{match.typicalEducation ?? 'Education data unavailable'}</span>
              <span>{match.typicalOnTheJobTraining ?? match.relatedWorkExperience ?? 'Training detail unavailable'}</span>
              <span>{match.interestScore}% interest alignment</span>
              <span>{match.educationFit}% education-path fit</span>
              {#if match.workValueFit !== null}<span>{match.workValueFit}% work-value alignment</span>{/if}
            </div>
            <p>{match.highlights[0] ?? 'Explore this occupation profile to learn what the work involves and how to enter the field.'}</p>
          </div>
          <span class="career-match-arrow" aria-hidden="true">→</span>
        </a>
      {/each}
    </div>

    <Card padding="lg">
      <h3>How to interpret your matches</h3>
      <p>Your overall match weighs your RIASEC interest pattern, typical education and training, the priority you selected, and your work-value preferences when O*NET data is available. It is a comparison aid, not a probability of getting hired or a prediction that you will enjoy the job.</p>
      <p class="fine-print">Work-value alignment compares what you said matters with occupational values reported by O*NET. It is not a satisfaction or happiness score. BLS wages and growth are national occupation-level estimates, not starting pay or year-by-year salary progression. Wages vary by employer, location, experience, and specialization.</p>
    </Card>
  {:else}
    <div class="career-intro-grid">
      <Card padding="lg">
        <Badge tone="info">8 short steps · 30 ratings</Badge>
        <h2>Find work that fits how you want to live</h2>
        <p>Answer 24 questions about activities you enjoy and 6 about the work values that matter to you, then share your education, training, pay, and career priorities.</p>
        <ul class="career-feature-list">
          <li>Discover careers beyond the job titles you already know.</li>
          <li>Compare interest and work-value alignment with education, pay, and projected demand.</li>
          <li>Browse hundreds of occupation guides, example tasks, qualifications, and national market data.</li>
          <li>Save multiple assessments, revisit older results, or edit a previous answer set.</li>
        </ul>
        <button class="primary" type="button" disabled={!data.dataStatus.ready} onclick={() => beginAssessment(null, false)}>Start career assessment</button>
        <p class="fine-print">Usually 6–8 minutes · No right or wrong answers · History is saved locally</p>
      </Card>
      <Card padding="lg">
        <h3>What Maxer evaluates</h3>
        <div class="career-interest-preview">
          {#each CAREER_INTERESTS as interest (interest.code)}
            <div><span class="career-interest-code">{interest.code}</span><div><strong>{interest.label}</strong><small>{interest.description}</small></div></div>
          {/each}
        </div>
      </Card>
    </div>
    <Card padding="lg">
      <h3>What happens after the assessment?</h3>
      <p>Your results include ranked career directions, plain-language job descriptions, common duties, typical entry education, related experience and on-the-job training, national pay, projected growth, and average annual openings. You can estimate whether a specific training investment could pay off using your own cost and income figures.</p>
      <p class="fine-print">The assessment is an exploratory tool, not a validated psychometric test, aptitude test, clinical assessment, or prediction of job satisfaction. Use results as a starting point for research, informational interviews, job shadowing, and checking local licensing requirements.</p>
    </Card>
  {/if}
</main>

<style>
  .career-finder-page { display: grid; gap: 1.25rem; }
  .career-hub-panel, .career-history-panel { display: grid; gap: 1rem; padding: 1.25rem; border: 1px solid var(--mx-border); border-radius: 1rem; background: var(--mx-surface); }
  .career-hub-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .career-hub-heading h2 { margin: .5rem 0; }
  .career-hub-heading p { margin: 0; color: var(--mx-muted); max-width: 58rem; }
  .career-hub-count { color: var(--mx-muted); font-size: .85rem; white-space: nowrap; }
  .career-catalog-filters { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: .8rem; padding: 1rem; border-radius: .8rem; background: var(--mx-surface-muted); }
  .career-catalog-filters label, .career-describe-input { display: grid; gap: .35rem; min-width: 0; }
  .career-catalog-filters label > span, .career-describe-input > span { color: var(--mx-muted); font-size: .8rem; font-weight: 650; }
  .career-catalog-filters input, .career-catalog-filters select, .career-describe-input textarea { width: 100%; min-width: 0; border: 1px solid var(--mx-border); border-radius: .65rem; padding: .7rem; background: var(--mx-surface); color: var(--mx-text); }
  .career-catalog-query { grid-column: span 2; }
  .career-job-description-filter { display: flex !important; align-items: center; gap: .55rem !important; align-self: end; min-height: 2.5rem; }
  .career-job-description-filter input { width: 1rem; min-width: 1rem; height: 1rem; accent-color: var(--mx-accent); }
  .career-job-description-filter span { color: var(--mx-text) !important; font-weight: 500 !important; }
  .career-catalog-actions { display: flex; align-items: center; gap: 1rem; grid-column: 1/-1; }
  .career-catalog-results, .career-description-results { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .8rem; }
  .career-catalog-card, .career-description-card { display: grid; align-content: start; gap: .55rem; min-width: 0; padding: 1rem; border: 1px solid var(--mx-border); border-radius: .85rem; }
  .career-catalog-card-top { display: flex; justify-content: space-between; align-items: center; gap: .5rem; }
  .career-soc { color: var(--mx-muted); font-size: .75rem; font-variant-numeric: tabular-nums; }
  .career-catalog-title { color: var(--mx-text); font-weight: 750; text-decoration: none; }
  .career-catalog-title:hover, .career-description-title a:hover { color: var(--mx-accent); }
  .career-catalog-card > p, .career-description-card > p { margin: 0; color: var(--mx-muted); font-size: .86rem; line-height: 1.5; }
  .career-catalog-card .career-sample-task { color: var(--mx-text); }
  .career-catalog-metrics { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .65rem; margin-top: .35rem; }
  .career-catalog-metrics > span { display: grid; gap: .15rem; min-width: 0; }
  .career-catalog-metrics strong { font-size: .9rem; overflow-wrap: anywhere; }
  .career-catalog-metrics small { color: var(--mx-muted); font-size: .72rem; }
  .career-catalog-links { display: flex; flex-wrap: wrap; gap: 1rem; margin-top: .35rem; font-size: .85rem; }
  .career-catalog-pagination { display: flex; align-items: center; justify-content: space-between; gap: 1rem; color: var(--mx-muted); font-size: .83rem; }
  .career-catalog-pagination > div { display: flex; gap: .5rem; }
  .career-catalog-pagination a { padding: .5rem .75rem; border: 1px solid var(--mx-border); border-radius: .6rem; color: var(--mx-text); text-decoration: none; }
  .career-describe-input textarea { resize: vertical; line-height: 1.55; }
  .career-live-job-list { display: grid; gap: .75rem; }
  .career-live-job-card { display: grid; gap: .55rem; padding: 1rem; border: 1px solid var(--mx-border); border-radius: .85rem; }
  .career-live-job-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; }
  .career-live-job-heading > div { display: grid; gap: .2rem; min-width: 0; }
  .career-live-job-title { color: var(--mx-text); font-size: 1rem; font-weight: 750; text-decoration: none; }
  .career-live-job-heading strong { font-size: .88rem; }
  .career-live-job-heading span, .career-live-job-meta { color: var(--mx-muted); font-size: .78rem; }
  .career-live-job-meta { display: flex; flex-wrap: wrap; gap: .5rem 1rem; align-items: center; }
  .career-live-job-meta strong { color: var(--mx-text); font-size: .92rem; }
  .career-live-job-card > p { margin: 0; color: var(--mx-muted); font-size: .85rem; line-height: 1.5; }
  .career-live-job-details { border-top: 1px solid var(--mx-border); padding-top: .55rem; }
  .career-live-job-details summary { cursor: pointer; color: var(--mx-accent); font-size: .84rem; font-weight: 650; }
  .career-live-job-full-description { white-space: pre-wrap; overflow-wrap: anywhere; margin: .75rem 0; font-size: .86rem; line-height: 1.6; }
  .career-live-job-details dl { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .55rem; margin: 0; }
  .career-live-job-details dl > div { min-width: 0; }
  .career-live-job-details dt { color: var(--mx-muted); font-size: .72rem; }
  .career-live-job-details dd { margin: .1rem 0 0; overflow-wrap: anywhere; font-size: .82rem; }
  .career-live-job-actions { display: flex; flex-wrap: wrap; gap: 1rem; font-size: .84rem; }
  .career-history-heading-actions { display: flex; align-items: center; gap: .6rem; }
  .career-describe-actions { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
  .career-description-title { display: flex; align-items: flex-start; justify-content: space-between; gap: .5rem; }
  .career-description-title a { color: var(--mx-text); font-weight: 750; text-decoration: none; }
  .career-description-meta { display: flex; flex-wrap: wrap; gap: .5rem .9rem; color: var(--mx-muted); font-size: .78rem; }
  .career-evidence-tags { display: flex; flex-wrap: wrap; gap: .35rem; }
  .career-description-reasons { margin: 0; padding-left: 1.15rem; color: var(--mx-muted); font-size: .78rem; line-height: 1.5; }
  .career-avoid-conflict { margin: 0; padding: .55rem .7rem; border-radius: .6rem; background: var(--mx-surface-muted); color: var(--mx-muted); font-size: .78rem; line-height: 1.5; }
  .career-evidence-tags span { border-radius: 999px; padding: .2rem .55rem; color: var(--mx-muted); background: var(--mx-surface-muted); font-size: .72rem; }
  .career-history-list { display: grid; gap: .55rem; }
  .career-history-heading-actions { display: flex; align-items: center; gap: .6rem; }
  .career-history-item { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: .85rem; border: 1px solid var(--mx-border); border-radius: .75rem; }
  .career-history-item.active { border-color: var(--mx-accent); }
  .career-history-item > div:first-child { display: grid; gap: .2rem; min-width: 0; }
  .career-history-item small { color: var(--mx-muted); }
  .career-history-actions { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; }
  .career-history-actions button { padding: .5rem .65rem; }
  .danger-quiet { border: 1px solid var(--mx-border); background: transparent; color: var(--mx-danger); border-radius: .6rem; cursor: pointer; }
  .career-history-notice, .career-empty { color: var(--mx-muted); margin: 0; }
  .career-value-profile { display: grid; gap: .6rem; border-top: 1px solid var(--mx-border); padding-top: 1rem; margin-top: 1.3rem; }
  .career-value-profile h3 { margin: 0; }
  .career-value-profile > p { margin: 0; }
  .career-value-row { display: grid; grid-template-columns: minmax(8rem,1fr) minmax(8rem,2fr) 3.5rem; align-items: center; gap: .8rem; font-size: .85rem; }
  .career-value-row strong { text-align: right; font-variant-numeric: tabular-nums; }
  .career-intro-grid { display: grid; grid-template-columns: 1.1fr .9fr; gap: 1rem; align-items: stretch; }
  .career-intro-grid h2, .career-assessment-heading h2, .career-results-heading h2 { margin: .6rem 0; }
  .career-feature-list { display: grid; gap: .6rem; padding-left: 1.2rem; margin: 1.2rem 0; }
  .career-interest-preview { display: grid; gap: .8rem; margin-top: 1rem; }
  .career-interest-preview > div { display: flex; align-items: center; gap: .8rem; }
  .career-interest-code { display: grid; place-items: center; flex: 0 0 2rem; height: 2rem; border-radius: .6rem; background: var(--mx-surface-muted); font-weight: 750; }
  .career-interest-preview small, .career-interest-row small { display: block; color: var(--mx-muted); margin-top: .15rem; }
  .career-status { display: flex; justify-content: space-between; gap: 1rem; }
  .career-assessment-heading, .career-results-heading, .career-match-section-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .career-progress-count { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .career-progress-track, .career-interest-track, .career-score-track { overflow: hidden; height: .5rem; background: var(--mx-surface-muted); border-radius: 999px; }
  .career-progress-track > span, .career-interest-track > span, .career-score-track > span { display: block; height: 100%; background: var(--mx-accent); border-radius: inherit; }
  .career-scale-hint { margin: 1.2rem 0 .6rem; color: var(--mx-muted); font-size: .85rem; }
  .career-question-list { display: grid; gap: 1rem; margin-top: 1rem; }
  .career-question { border: 0; border-bottom: 1px solid var(--mx-border); padding: 0 0 1rem; margin: 0; min-width: 0; }
  .career-question legend { font-weight: 650; margin-bottom: .65rem; }
  .career-rating-options { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: .5rem; }
  .career-rating-options button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .3rem; min-height: 4rem; border: 1px solid var(--mx-border); border-radius: .7rem; background: var(--mx-surface); color: var(--mx-text); padding: .45rem .25rem; font-size: .75rem; cursor: pointer; }
  .career-rating-options button.chosen { border-color: var(--mx-accent); background: color-mix(in srgb, var(--mx-accent) 11%, var(--mx-surface)); }
  .rating-value { display: grid; place-items: center; width: 1.55rem; height: 1.55rem; border-radius: 50%; background: var(--mx-surface-muted); font-weight: 750; font-size: .8rem; }
  .career-context-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; margin-top: 1.5rem; }
  .career-context-grid label { display: grid; gap: .5rem; font-weight: 600; }
  .career-context-grid select, .career-context-grid input { width: 100%; border: 1px solid var(--mx-border); border-radius: .65rem; background: var(--mx-surface); color: var(--mx-text); padding: .75rem; }
  .career-context-grid small { color: var(--mx-muted); font-weight: 400; }
  .career-input-prefix { position: relative; display: flex; align-items: center; }
  .career-input-prefix > span { position: absolute; left: .8rem; color: var(--mx-muted); }
  .career-input-prefix input { padding-left: 1.7rem; }
  .career-step-actions { display: flex; justify-content: space-between; gap: .75rem; margin-top: 1.4rem; }
  .career-privacy-note { margin: 1rem 0 0; }
  .career-error { color: var(--mx-danger); font-weight: 600; }
  .career-results-heading { align-items: end; }
  .career-interest-bars { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem 1.5rem; margin-top: 1rem; }
  .career-interest-row > div:first-child { display: flex; justify-content: space-between; gap: .8rem; margin-bottom: .4rem; }
  .career-interest-row > div:first-child span { font-variant-numeric: tabular-nums; color: var(--mx-muted); }
  .career-interest-row small { font-size: .8rem; margin-top: .35rem; }
  .career-match-list { display: grid; gap: .65rem; }
  .career-match-card { display: grid; grid-template-columns: 2.5rem minmax(0, 1fr) 1.25rem; align-items: start; gap: .85rem; padding: 1rem; border: 1px solid var(--mx-border); border-radius: .85rem; background: var(--mx-surface); color: inherit; text-decoration: none; transition: border-color .15s ease, transform .15s ease; }
  .career-match-card:hover { border-color: var(--mx-accent); transform: translateY(-1px); }
  .career-match-rank { display: grid; place-items: center; height: 2.5rem; border-radius: .65rem; background: var(--mx-surface-muted); font-weight: 750; font-variant-numeric: tabular-nums; }
  .career-match-title-row { display: flex; justify-content: space-between; gap: .8rem; align-items: start; }
  .career-match-title-row h4 { margin: .15rem 0 .5rem; }
  .career-match-metrics { display: flex; flex-wrap: wrap; gap: .4rem 1rem; margin-top: .6rem; color: var(--mx-muted); font-size: .8rem; }
  .career-match-main p { color: var(--mx-muted); margin: .5rem 0 0; font-size: .88rem; }
  .career-match-arrow { color: var(--mx-muted); font-size: 1.2rem; padding-top: .2rem; }
  .career-results-heading > button { flex: 0 0 auto; }
  @media (max-width: 760px) {
    .career-intro-grid, .career-context-grid, .career-interest-bars, .career-catalog-results, .career-description-results { grid-template-columns: 1fr; }
    .career-catalog-filters { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .career-history-item, .career-describe-actions, .career-hub-heading, .career-live-job-heading { align-items: flex-start; flex-direction: column; }
    .career-live-job-details dl { grid-template-columns: 1fr; }
    .career-catalog-query { grid-column: 1/-1; }
    .career-value-row { grid-template-columns: minmax(6rem,1fr) minmax(5rem,1fr) 3rem; gap: .45rem; }
    .career-catalog-pagination { align-items: flex-start; flex-direction: column; }
    .career-rating-options { gap: .25rem; }
    .career-rating-options button { font-size: .67rem; }
    .career-match-card { grid-template-columns: 2rem minmax(0,1fr); }
    .career-match-arrow { display: none; }
    .career-match-title-row, .career-results-heading { flex-direction: column; align-items: flex-start; }
  }
</style>
