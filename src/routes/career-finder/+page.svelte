<script lang="ts">
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import {
    CAREER_EDUCATION_OPTIONS,
    CAREER_INTERESTS,
    CAREER_PRIORITY_OPTIONS,
    CAREER_QUESTION_COUNT,
    CAREER_QUESTION_GROUPS,
    CAREER_RATING_LABELS,
    CAREER_TRAINING_OPTIONS,
    type CareerAssessmentAnswers,
    type CareerEducationLevel,
    type CareerPriority,
    type CareerTrainingCommitment
  } from '#lib/career-assessment.js';
  import type { PageData } from './$types.js';

  export let data: PageData;

  let assessment = data.assessment;
  let started = false;
  let step = 0;
  let ratings: Record<string, number> = {};
  let educationLevel: CareerEducationLevel = 'high-school';
  let trainingCommitment: CareerTrainingCommitment = 'open';
  let minimumAnnualPay = 0;
  let priority: CareerPriority = 'interest';
  let saving = false;
  let errorMessage = '';
  $: currentGroup = CAREER_QUESTION_GROUPS[Math.min(step, CAREER_QUESTION_GROUPS.length - 1)]!;
  $: answeredCount = Object.keys(ratings).length;
  $: payTargetValid = priority !== 'pay' || (Number.isFinite(Number(minimumAnnualPay)) && Number(minimumAnnualPay) > 0);
  $: currentStepComplete = step < CAREER_QUESTION_GROUPS.length
    ? currentGroup.questions.every((question) => ratings[question.id] !== undefined)
    : answeredCount === CAREER_QUESTION_COUNT;

  function chooseRating(questionId: string, rating: number) {
    ratings = { ...ratings, [questionId]: rating };
  }

  function beginAssessment() {
    ratings = assessment ? { ...assessment.answers.ratings } : {};
    if (assessment) {
      educationLevel = assessment.answers.educationLevel;
      trainingCommitment = assessment.answers.trainingCommitment;
      minimumAnnualPay = assessment.answers.minimumAnnualPay;
      priority = assessment.answers.priority;
    }
    step = 0;
    started = true;
    errorMessage = '';
  }

  function nextStep() {
    if (!currentStepComplete) return;
    step = Math.min(CAREER_QUESTION_GROUPS.length, step + 1);
    errorMessage = '';
  }

  function previousStep() {
    step = Math.max(0, step - 1);
    errorMessage = '';
  }

  async function submitAssessment() {
    if (answeredCount !== CAREER_QUESTION_COUNT || saving) return;
    const answers: CareerAssessmentAnswers = {
      ratings,
      educationLevel,
      trainingCommitment,
      minimumAnnualPay: Math.max(0, Math.min(400000, Math.round(Number(minimumAnnualPay) || 0))),
      priority
    };
    saving = true;
    errorMessage = '';
    try {
      const response = await fetch('/api/career-assessments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(answers)
      });
      const payload = await response.json() as { assessment?: typeof assessment; error?: string };
      if (!response.ok || !payload.assessment) throw new Error(payload.error ?? 'Your assessment could not be saved.');
      assessment = payload.assessment;
      started = false;
      step = 0;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Your assessment could not be saved.';
    } finally {
      saving = false;
    }
  }

  function formatPay(value: number | null) {
    return value === null ? 'Not available' : new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
  }
</script>

<svelte:head>
  <title>Find My Career · Maxer</title>
  <meta name="description" content="Explore career paths matched to your interests, education plans, and priorities." />
</svelte:head>

<main class="content standalone career-finder-page">
  <PageHeader eyebrow="CAREER DISCOVERY" title="Find My Career" description="A practical career assessment that turns your interests and real-world priorities into career paths worth exploring." />

  {#if !data.dataStatus.ready}
    <Card padding="lg">
      <div class="career-status">
        <div>
          <Badge tone="warning">Career data syncing</Badge>
          <h2>Preparing career profiles</h2>
          <p>Maxer is importing official occupation-interest profiles and task descriptions. Start the Maxer worker and return when the data sync is complete.</p>
          <p class="fine-print">{data.dataStatus.occupations.toLocaleString()} occupations · {data.dataStatus.interestProfiles.toLocaleString()} interest ratings · {data.dataStatus.tasks.toLocaleString()} task statements</p>
        </div>
      </div>
    </Card>
  {:else if started}
    <Card padding="lg">
      <div class="career-assessment-heading">
        <div>
          <p class="eyebrow">STEP {step + 1} OF 7</p>
          <h2>{step < 6 ? currentGroup.title : 'Your education and priorities'}</h2>
          <p>{step < 6 ? 'Rate how appealing each activity sounds. Think about the work itself, not whether you already have the skills.' : 'These details help separate interesting careers from paths that fit your current plans.'}</p>
        </div>
        <strong class="career-progress-count">{Math.min(answeredCount, CAREER_QUESTION_COUNT)}/{CAREER_QUESTION_COUNT}</strong>
      </div>
      <div class="career-progress-track" role="progressbar" aria-label="Assessment progress" aria-valuemin="0" aria-valuemax="7" aria-valuenow={step + 1}>
        <span style={'width:' + ((step + 1) / 7 * 100) + '%'}></span>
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
        {#if step < 6}
          <button class="primary" type="button" disabled={!currentStepComplete} onclick={nextStep}>Continue</button>
        {:else}
          <button class="primary" type="button" disabled={answeredCount !== CAREER_QUESTION_COUNT || !payTargetValid || saving} onclick={submitAssessment}>{saving ? 'Finding career matches…' : 'Find my careers'}</button>
        {/if}
      </div>
      <p class="fine-print career-privacy-note">Your answers stay in this local Maxer database. The questionnaire takes about 4–6 minutes, and you can retake it whenever your priorities change.</p>
    </Card>
  {:else if assessment}
    <section class="career-results-heading">
      <div>
        <Badge tone="success">Assessment complete</Badge>
        <h2>Your career matches</h2>
        <p>Based on {CAREER_QUESTION_COUNT} interest ratings, your education plans, and the priority you selected.</p>
        <p class="fine-print">Completed {new Date(assessment.createdAt).toLocaleString()}</p>
      </div>
      <button class="secondary" type="button" onclick={beginAssessment}>Retake assessment</button>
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
    </Card>

    {#if !data.dataStatus.marketDataAvailable}<p class="fine-print">National BLS labor-market data is not available in the current data cache. Interest-based matches are still available; pay and outlook details will appear after the BLS data refresh.</p>{/if}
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
              <span>{match.typicalEducation ?? 'Education data unavailable'}</span>
            </div>
            <p>{match.highlights[0] ?? 'Explore this occupation profile to learn what the work involves and how to enter the field.'}</p>
          </div>
          <span class="career-match-arrow" aria-hidden="true">→</span>
        </a>
      {/each}
    </div>

    <Card padding="lg">
      <h3>How to interpret your matches</h3>
      <p>Match scores compare the pattern of your stated interests with O*NET occupation-interest profiles. Education and your selected priority also influence the ranking. A score is not a probability of getting hired, an aptitude test, or a guarantee that you will enjoy the job.</p>
      <p class="fine-print">Career data is based on O*NET occupational profiles and U.S. Bureau of Labor Statistics projections. Pay is a national median for the occupation, not an entry-level offer or a local salary guarantee. Some careers have very different specializations and licensing requirements.</p>
    </Card>
  {:else}
    <div class="career-intro-grid">
      <Card padding="lg">
        <Badge tone="info">7 short steps</Badge>
        <h2>Find work you may actually enjoy</h2>
        <p>Answer 24 short questions about the activities you like, then tell Maxer what education and training paths you would consider and what you value most.</p>
        <ul class="career-feature-list">
          <li>Discover careers beyond the job titles you already know.</li>
          <li>Compare interest alignment with education, pay, and projected demand.</li>
          <li>Open detailed career guides with tasks, qualifications, and a personal ROI calculator.</li>
        </ul>
        <button class="primary" type="button" disabled={!data.dataStatus.ready} onclick={beginAssessment}>Start career assessment</button>
        <p class="fine-print">Usually 4–6 minutes · No right or wrong answers · Retake at any time</p>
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
      <p class="fine-print">The assessment is a guided exploration tool, not a clinical or validated psychometric instrument. Use the results as a starting point for research, informational interviews, job shadowing, and checking local licensing requirements.</p>
    </Card>
  {/if}
</main>

<style>
  .career-finder-page { display: grid; gap: 1.25rem; }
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
    .career-intro-grid, .career-context-grid, .career-interest-bars { grid-template-columns: 1fr; }
    .career-rating-options { gap: .25rem; }
    .career-rating-options button { font-size: .67rem; }
    .career-match-card { grid-template-columns: 2rem minmax(0,1fr); }
    .career-match-arrow { display: none; }
    .career-match-title-row, .career-results-heading { flex-direction: column; align-items: flex-start; }
  }
</style>
