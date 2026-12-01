<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { showToast } from '#lib/ui/toasts.js';
  import { calculateAnnualizedBasePay, calculateOfferPriorityScore } from '#lib/offer-evaluation-math.js';
  import { buildOfferNegotiationDraft, calculateOfferNegotiationPosition } from '#lib/offer-negotiation.js';

  export let data: PageData;

  type Evaluation = PageData['evaluation'];
  type AmountKey = 'basePayAmount' | 'targetAnnualBonus' | 'signingBonus' | 'annualEquityEstimate' |
    'paidTimeOffDays' | 'employeeHealthPremiumMonthly' | 'retirementMatchPercent' | 'commuteDaysPerWeek';
  type DateTimeKey = 'offerReceivedAt' | 'responseDeadline';

  let draft: Evaluation = JSON.parse(JSON.stringify(data.evaluation)) as Evaluation;
  let questionsText = draft.questionsToClarify.join('\n');
  let negotiationPrioritiesText = draft.negotiationPlan.priorities.join('\n');
  let saving = false;
  let errorMessage = '';
  let notice = '';

  $: annualizedBase = calculateAnnualizedBasePay(draft.basePayAmount, draft.basePayPeriod, draft.hoursPerWeek);
  $: targetAnnualCash = annualizedBase === null
    ? null
    : Math.round((annualizedBase + (draft.targetAnnualBonus ?? 0)) * 100) / 100;
  $: priorityMetrics = calculateOfferPriorityScore(draft.ratings);
  $: negotiationPosition = calculateOfferNegotiationPosition(
    annualizedBase,
    draft.negotiationPlan.targetAnnualBasePay,
    draft.negotiationPlan.minimumAnnualBasePay
  );
  $: negotiationMessage = buildOfferNegotiationDraft({
    title: data.application.title,
    employerName: data.application.employerName,
    currency: draft.basePayCurrency,
    plan: { ...draft.negotiationPlan, priorities: negotiationPrioritiesText.split(/\r?\n/).map((item) => item.trim()).filter(Boolean) }
  });
  $: readinessCount = [
    draft.writtenTermsReviewed,
    draft.compensationConfirmed,
    draft.benefitEligibilityConfirmed,
    draft.workArrangementConfirmed,
    draft.contingenciesReviewed,
    draft.timelineConfirmed
  ].filter(Boolean).length;
  $: comparisonCurrencies = [...new Set(data.comparisons
    .filter((item) => item.metrics.annualizedBasePay !== null)
    .map((item) => item.metrics.currency))];
  $: currencyDifference = comparisonCurrencies.length > 1;

  function setAmount(key: AmountKey, value: string): void {
    const parsed = value.trim() === '' ? null : Number(value);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) return;
    draft = { ...draft, [key]: parsed } as Evaluation;
  }

  function setNegotiationAmount(
    key: 'targetAnnualBasePay' | 'minimumAnnualBasePay' | 'targetSigningBonus',
    value: string
  ): void {
    const parsed = value.trim() === '' ? null : Number(value);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0 || parsed > 100_000_000)) return;
    draft = {
      ...draft,
      negotiationPlan: { ...draft.negotiationPlan, [key]: parsed }
    };
  }

  async function copyNegotiationDraft(): Promise<void> {
    if (!negotiationMessage) return;
    try {
      await navigator.clipboard.writeText(negotiationMessage);
      showToast('Negotiation draft copied. Review and personalize it before sending.', { tone: 'success' });
    } catch {
      errorMessage = 'The draft could not be copied. Check clipboard permissions and try again.';
    }
  }

  function setDateTime(key: DateTimeKey, value: string): void {
    const iso = value ? new Date(value).toISOString() : null;
    draft = { ...draft, [key]: iso } as Evaluation;
  }

  function toLocalDateTime(value: string | null): string {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  function formatMoney(value: number | null, currency: string): string {
    if (value === null || !Number.isFinite(value)) return 'Not entered';
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
        maximumFractionDigits: 0
      }).format(value);
    } catch {
      return value.toLocaleString(undefined, { maximumFractionDigits: 0 }) + ' ' + currency;
    }
  }

  function formatDecision(value: string): string {
    return value.replace(/_/g, ' ');
  }

  function setRating(key: keyof Evaluation['ratings'], value: string): void {
    const rating = value === '' ? null : Number(value);
    if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) return;
    draft = {
      ...draft,
      ratings: { ...draft.ratings, [key]: { ...draft.ratings[key], rating } }
    };
  }

  function setImportance(key: keyof Evaluation['ratings'], value: string): void {
    const importance = Number(value);
    if (!Number.isInteger(importance) || importance < 1 || importance > 5) return;
    draft = {
      ...draft,
      ratings: { ...draft.ratings, [key]: { ...draft.ratings[key], importance } }
    };
  }

  function setRatingNotes(key: keyof Evaluation['ratings'], notes: string): void {
    draft = {
      ...draft,
      ratings: { ...draft.ratings, [key]: { ...draft.ratings[key], notes } }
    };
  }

  async function saveEvaluation(): Promise<void> {
    errorMessage = '';
    if (!negotiationPosition.rangeValid) {
      errorMessage = 'The minimum acceptable base pay cannot exceed the target base pay.';
      return;
    }
    saving = true;
    notice = '';
    try {
      const response = await fetch('/api/applications/' + encodeURIComponent(data.application.id) + '/offer-evaluation', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...draft,
          questionsToClarify: questionsText.split(/\r?\n/).map((item) => item.trim()).filter(Boolean),
          negotiationPlan: {
            ...draft.negotiationPlan,
            priorities: negotiationPrioritiesText.split(/\r?\n/).map((item) => item.trim()).filter(Boolean)
          }
        })
      });
      const result = await response.json() as { evaluation?: Evaluation; error?: string };
      if (!response.ok || !result.evaluation) throw new Error(result.error ?? 'Offer evaluation could not be saved.');
      draft = result.evaluation;
      questionsText = draft.questionsToClarify.join('\n');
      negotiationPrioritiesText = draft.negotiationPlan.priorities.join('\n');
      notice = 'Offer evaluation saved to this application.';
      showToast(notice, { tone: 'success' });
      await invalidateAll();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Offer evaluation could not be saved.';
    } finally {
      saving = false;
    }
  }
</script>

<svelte:head>
  <title>Offer Evaluation · {data.application.title} · Maxer</title>
  <meta name="description" content="Review and compare job offer terms, benefits, deadlines, and your own decision priorities." />
</svelte:head>

<main class="content standalone offer-evaluation-page">
  <PageHeader
    title="Offer Evaluation Studio"
    description="Capture the written terms, compare tracked offers, and evaluate each offer against your own priorities. Maxer does not decide for you or contact the employer."
  >
    <svelte:fragment slot="actions">
      <a class="secondary" href="/applications"><Icon name="arrow_back" size={16} />Applications</a>
      {#if data.application.postingUrl}
        <a class="quiet-button" href={data.application.postingUrl} target="_blank" rel="noopener noreferrer">Original posting <Icon name="open_in_new" size={14} /></a>
      {/if}
    </svelte:fragment>
  </PageHeader>

  <section class="panel offer-role-summary">
    <div>
      <p class="eyebrow">{formatDecision(data.application.status)}</p>
      <h2>{data.application.title}</h2>
      <p>{data.application.employerName} · {data.application.locationText ?? 'Location not disclosed'}</p>
    </div>
    <div class="offer-summary-metrics">
      <div><strong>{formatMoney(annualizedBase, draft.basePayCurrency)}</strong><span>Estimated annualized base</span></div>
      <div><strong>{formatMoney(targetAnnualCash, draft.basePayCurrency)}</strong><span>Base + target annual bonus</span></div>
      <div><strong>{priorityMetrics.score === null ? '—' : priorityMetrics.score + '/100'}</strong><span>Your weighted priority fit</span></div>
    </div>
  </section>

  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}

  <section class="panel offer-section" aria-labelledby="offer-documents-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">01 · OFFER RECORD</p>
        <h2 id="offer-documents-title">Written offer and timeline</h2>
        <p>Record only terms provided by the employer. A saved evaluation does not verify that a written offer exists.</p>
      </div>
      <Badge>{readinessCount}/6 reviewed</Badge>
    </div>
    <label class="check-option"><input type="checkbox" bind:checked={draft.writtenOfferReceived} /> I have received a written offer.</label>
    <div class="offer-form-grid">
      <label>Offer received date and time<input type="datetime-local" value={toLocalDateTime(draft.offerReceivedAt)} onchange={(event) => setDateTime('offerReceivedAt', event.currentTarget.value)} /></label>
      <label>Employer response deadline<input type="datetime-local" value={toLocalDateTime(draft.responseDeadline)} onchange={(event) => setDateTime('responseDeadline', event.currentTarget.value)} /></label>
      <label>Proposed start date<input type="date" value={draft.startDate ?? ''} oninput={(event) => draft.startDate = event.currentTarget.value || null} /></label>
    </div>
    <p class="fine-print">The response deadline is stored for reference. Saving it does not schedule a notification or change the application's follow-up reminder.</p>
  </section>

  <section class="panel offer-section" aria-labelledby="offer-pay-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">02 · COMPENSATION</p>
        <h2 id="offer-pay-title">Base pay and variable compensation</h2>
        <p>Use the amount and pay period stated in the offer. Target bonus, signing bonus, and equity stay separate from recurring base pay.</p>
      </div>
    </div>
    <div class="offer-form-grid offer-form-grid--three">
      <label>Base pay amount<input type="number" min="0" step="0.01" value={draft.basePayAmount ?? ''} oninput={(event) => setAmount('basePayAmount', event.currentTarget.value)} placeholder="Not entered" /></label>
      <label>Currency code<input type="text" maxlength="3" value={draft.basePayCurrency} oninput={(event) => draft.basePayCurrency = event.currentTarget.value.toUpperCase()} /></label>
      <label>Pay period
        <select bind:value={draft.basePayPeriod}>
          <option value="hour">Per hour</option><option value="day">Per day</option><option value="week">Per week</option><option value="month">Per month</option><option value="year">Per year</option>
        </select>
      </label>
    </div>
    <p class="fine-print">All monetary entries in this offer use the currency code above. Set a different offer's currency separately; Maxer does not convert currencies.</p>
    {#if draft.basePayPeriod === 'hour'}
      <label class="offer-hours-input">Paid hours per week<input type="number" min="1" max="100" step="0.5" value={draft.hoursPerWeek} oninput={(event) => draft.hoursPerWeek = Math.max(1, Math.min(100, Number(event.currentTarget.value) || 40))} /></label>
    {/if}
    <div class="offer-calculation">
      <div><span>Annualized base pay</span><strong>{formatMoney(annualizedBase, draft.basePayCurrency)}</strong></div>
      <div><span>Target annual cash (base + target bonus)</span><strong>{formatMoney(targetAnnualCash, draft.basePayCurrency)}</strong></div>
      <div><span>One-time signing bonus</span><strong>{formatMoney(draft.signingBonus, draft.basePayCurrency)}</strong></div>
      <div><span>Estimated annual equity value</span><strong>{formatMoney(draft.annualEquityEstimate, draft.basePayCurrency)}</strong></div>
    </div>
    <p class="fine-print">Annualization assumptions: 52 weeks per year, 260 workdays per year, 12 months per year. Hourly pay uses the weekly hours entered above. Target bonus is not guaranteed; signing bonus is one-time; equity value is your estimate and is not guaranteed cash compensation.</p>
    <div class="offer-form-grid">
      <label>Target annual bonus<input type="number" min="0" step="0.01" value={draft.targetAnnualBonus ?? ''} oninput={(event) => setAmount('targetAnnualBonus', event.currentTarget.value)} placeholder="Not entered" /></label>
      <label>One-time signing bonus<input type="number" min="0" step="0.01" value={draft.signingBonus ?? ''} oninput={(event) => setAmount('signingBonus', event.currentTarget.value)} placeholder="Not entered" /></label>
      <label>Estimated annual equity value<input type="number" min="0" step="0.01" value={draft.annualEquityEstimate ?? ''} oninput={(event) => setAmount('annualEquityEstimate', event.currentTarget.value)} placeholder="Not entered" /></label>
    </div>
    <label>Equity details<textarea rows="2" maxlength="2000" bind:value={draft.equityNotes} placeholder="Grant type, vesting schedule, cliff, refreshers, liquidity, or valuation assumptions…"></textarea></label>
  </section>

  <section class="panel offer-section" aria-labelledby="offer-benefits-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">03 · BENEFITS</p>
        <h2 id="offer-benefits-title">Benefits and recurring costs</h2>
        <p>Capture employee costs and eligibility separately from headline compensation.</p>
      </div>
    </div>
    <div class="offer-form-grid offer-form-grid--three">
      <label>Annual paid time off (days)<input type="number" min="0" max="366" step="0.5" value={draft.paidTimeOffDays ?? ''} oninput={(event) => setAmount('paidTimeOffDays', event.currentTarget.value)} placeholder="Not entered" /></label>
      <label>Your health premium / month ({draft.basePayCurrency})<input type="number" min="0" step="0.01" value={draft.employeeHealthPremiumMonthly ?? ''} oninput={(event) => setAmount('employeeHealthPremiumMonthly', event.currentTarget.value)} placeholder="Not entered" /></label>
      <label>Retirement match (%)<input type="number" min="0" max="100" step="0.1" value={draft.retirementMatchPercent ?? ''} oninput={(event) => setAmount('retirementMatchPercent', event.currentTarget.value)} placeholder="Not entered" /></label>
    </div>
    <label>Other benefits and eligibility<textarea rows="4" maxlength="4000" bind:value={draft.benefitNotes} placeholder="Medical plan options, deductible, out-of-pocket maximum, dental/vision, leave, waiting periods, vesting, education, or other benefits…"></textarea></label>
    {#if data.postedBenefits.length}
      <div class="offer-posting-reference">
        <h3>Benefits extracted from the original job posting</h3>
        <p>These are posting references, not confirmed offer terms.</p>
        <ul>
          {#each data.postedBenefits as benefit}
            <li>{benefit.text}<small>{benefit.tags.join(' · ')} · {Math.round(benefit.confidence * 100)}% extraction confidence</small></li>
          {/each}
        </ul>
      </div>
    {/if}
  </section>

  <section class="panel offer-section" aria-labelledby="offer-work-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">04 · WORK CONDITIONS</p>
        <h2 id="offer-work-title">Location, schedule, and contingencies</h2>
        <p>Record what the employer has confirmed, including any conditions that must be satisfied before employment begins.</p>
      </div>
    </div>
    <div class="offer-form-grid">
      <label>Work arrangement
        <select bind:value={draft.workArrangement}>
          <option value="unspecified">Not specified</option><option value="onsite">On-site</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option>
        </select>
      </label>
      <label>Work location<input maxlength="500" bind:value={draft.workLocation} placeholder="Office address, city, or remote region" /></label>
      <label>Required commute days per week<input type="number" min="0" max="7" step="1" value={draft.commuteDaysPerWeek ?? ''} oninput={(event) => setAmount('commuteDaysPerWeek', event.currentTarget.value)} placeholder="Not entered" /></label>
    </div>
    <label>Contingencies and conditions<textarea rows="3" maxlength="3000" bind:value={draft.contingencyNotes} placeholder="Background check, references, drug screening, work authorization, relocation, probation, or other written conditions…"></textarea></label>
  </section>

  <section class="panel offer-section" aria-labelledby="offer-priorities-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">05 · YOUR PRIORITIES</p>
        <h2 id="offer-priorities-title">Rate this offer against what matters to you</h2>
        <p>Rate each factor from 1 (poor fit) to 5 (strong fit), then set its importance from 1 to 5. Unrated factors are excluded from the calculation.</p>
      </div>
      <div class="offer-priority-score"><strong>{priorityMetrics.score === null ? '—' : priorityMetrics.score}</strong><span>{priorityMetrics.score === null ? 'No factors rated' : 'Priority-weighted / 100'}</span></div>
    </div>
    <div class="offer-priority-list">
      {#each data.factors as factor}
        <article class="offer-priority-row">
          <div class="offer-priority-heading"><strong>{factor.label}</strong>
            <small>{draft.ratings[factor.key].rating === null ? 'Not rated' : 'Rating ' + draft.ratings[factor.key].rating + '/5'}</small>
          </div>
          <div class="offer-priority-controls">
            <label>Fit rating
              <select value={draft.ratings[factor.key].rating ?? ''} onchange={(event) => setRating(factor.key, event.currentTarget.value)}>
                <option value="">Not rated</option><option value="1">1 · Poor fit</option><option value="2">2 · Below expectations</option><option value="3">3 · Acceptable</option><option value="4">4 · Good fit</option><option value="5">5 · Excellent fit</option>
              </select>
            </label>
            <label>Importance
              <select value={draft.ratings[factor.key].importance} onchange={(event) => setImportance(factor.key, event.currentTarget.value)}>
                <option value="1">1 · Low</option><option value="2">2</option><option value="3">3 · Medium</option><option value="4">4</option><option value="5">5 · Critical</option>
              </select>
            </label>
          </div>
          <label>Notes<input maxlength="1000" value={draft.ratings[factor.key].notes} oninput={(event) => setRatingNotes(factor.key, event.currentTarget.value)} placeholder="Why this rating matters…" /></label>
        </article>
      {/each}
    </div>
    <p class="fine-print">This score summarizes only your own entered ratings and importance weights. It is not an objective job-quality score, financial forecast, or recommendation. Different offers may use different personal ratings.</p>
  </section>

  <section class="panel offer-section" aria-labelledby="offer-negotiation-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">06 · NEGOTIATION PLAN</p>
        <h2 id="offer-negotiation-title">Set your terms before the conversation</h2>
        <p>These are your own targets, not Maxer recommendations. Enter annual base-pay figures in the offer currency. Your minimum is private planning information and is never inserted into the draft message.</p>
      </div>
      <Badge tone={negotiationPosition.rangeValid ? 'neutral' : 'danger'}>{negotiationPosition.rangeValid ? 'Range valid' : 'Review target range'}</Badge>
    </div>
    <div class="offer-form-grid offer-form-grid--three">
      <label>Target annual base pay ({draft.basePayCurrency})
        <input type="number" min="0" max="100000000" step="0.01" value={draft.negotiationPlan.targetAnnualBasePay ?? ''} oninput={(event) => setNegotiationAmount('targetAnnualBasePay', event.currentTarget.value)} placeholder="Not entered" />
      </label>
      <label>Minimum acceptable annual base ({draft.basePayCurrency})
        <input type="number" min="0" max="100000000" step="0.01" value={draft.negotiationPlan.minimumAnnualBasePay ?? ''} oninput={(event) => setNegotiationAmount('minimumAnnualBasePay', event.currentTarget.value)} placeholder="Private · not shared" />
      </label>
      <label>Target one-time signing bonus ({draft.basePayCurrency})
        <input type="number" min="0" max="100000000" step="0.01" value={draft.negotiationPlan.targetSigningBonus ?? ''} oninput={(event) => setNegotiationAmount('targetSigningBonus', event.currentTarget.value)} placeholder="Not entered" />
      </label>
    </div>
    {#if !negotiationPosition.rangeValid}
      <p class="error" role="alert">Your minimum acceptable base pay is higher than your target. Adjust one of the amounts before saving.</p>
    {:else if negotiationPosition.targetGap !== null}
      <p class="offer-negotiation-gap">
        Your target is <strong>{formatMoney(Math.abs(negotiationPosition.targetGap), draft.basePayCurrency)}</strong>
        {negotiationPosition.targetGap > 0 ? ' above' : negotiationPosition.targetGap < 0 ? ' below' : ' equal to'}
        the recorded annualized offer{negotiationPosition.targetGapPercent === null ? '.' : ' (' + (negotiationPosition.targetGapPercent > 0 ? '+' : '') + negotiationPosition.targetGapPercent.toFixed(1) + '%).'}
      </p>
      {#if negotiationPosition.minimumGap !== null}
        <p class="fine-print">Your private minimum is {formatMoney(Math.abs(negotiationPosition.minimumGap), draft.basePayCurrency)} {negotiationPosition.minimumGap > 0 ? 'above' : negotiationPosition.minimumGap < 0 ? 'below' : 'equal to'} the recorded offer. This value is never included in the copied draft.</p>
      {/if}
    {:else}
      <p class="fine-print">Enter the offered base pay above to compare it with your own target and minimum.</p>
    {/if}
    <label>Priorities to discuss · one per line
      <textarea rows="3" maxlength="3200" bind:value={negotiationPrioritiesText} placeholder={'Additional PTO\nHybrid schedule\nProfessional development budget'}></textarea>
    </label>
    <label>Supporting evidence and context
      <textarea rows="3" maxlength="3000" bind:value={draft.negotiationPlan.supportingEvidence} placeholder="Record specific responsibilities, schedule requirements, relevant experience, or written terms that you can accurately discuss."></textarea>
    </label>
    <label>Fallback terms to consider
      <textarea rows="2" maxlength="2000" bind:value={draft.negotiationPlan.fallbackOptions} placeholder="For example: additional PTO, signing bonus, adjusted start date, or a written compensation review date."></textarea>
    </label>
    <label>Private preparation notes
      <textarea rows="2" maxlength="3000" bind:value={draft.negotiationPlan.privateNotes} placeholder="Record your constraints and points to remember. These notes are not included in the copied message."></textarea>
    </label>
    <div class="offer-negotiation-preview">
      <div class="section-heading">
        <div><h3>Draft conversation message</h3><p>Generated only from the targets and context you entered. Review and personalize it before sending.</p></div>
        <button class="secondary" type="button" onclick={copyNegotiationDraft} disabled={!negotiationMessage || !negotiationPosition.rangeValid}>Copy draft</button>
      </div>
      {#if negotiationMessage}
        <pre>{negotiationMessage}</pre>
      {:else}
        <p class="empty-hint">Add a target, priority, or supporting detail to build a draft.</p>
      {/if}
      <p class="fine-print">The copied message excludes your minimum acceptable base pay and private preparation notes. Maxer does not email the employer or send this message.</p>
    </div>
  </section>

  <section class="panel offer-section" aria-labelledby="offer-review-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">07 · VERIFY BEFORE DECIDING</p>
        <h2 id="offer-review-title">Review checklist</h2>
        <p>Mark a term reviewed only after confirming it in the written offer or with the employer.</p>
      </div>
      <Badge>{readinessCount}/6 complete</Badge>
    </div>
    <div class="offer-checklist">
      <label class="check-option"><input type="checkbox" bind:checked={draft.writtenTermsReviewed} /> I reviewed the complete written offer and attached policies.</label>
      <label class="check-option"><input type="checkbox" bind:checked={draft.compensationConfirmed} /> Base pay, pay period, bonus conditions, and any clawbacks are clear.</label>
      <label class="check-option"><input type="checkbox" bind:checked={draft.benefitEligibilityConfirmed} /> Benefit costs, eligibility, enrollment dates, and waiting periods are clear.</label>
      <label class="check-option"><input type="checkbox" bind:checked={draft.workArrangementConfirmed} /> Work location, schedule, hours, and travel expectations are clear.</label>
      <label class="check-option"><input type="checkbox" bind:checked={draft.contingenciesReviewed} /> Background checks and other offer contingencies are understood.</label>
      <label class="check-option"><input type="checkbox" bind:checked={draft.timelineConfirmed} /> Start date and response deadline are confirmed.</label>
    </div>
  </section>

  <section class="panel offer-section" aria-labelledby="offer-questions-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">08 · CLARIFY AND DECIDE</p>
        <h2 id="offer-questions-title">Questions and decision record</h2>
        <p>List unresolved terms to discuss. Recording a decision here does not accept, decline, or negotiate with the employer automatically.</p>
      </div>
    </div>
    <label>Questions to clarify · one per line<textarea rows="5" maxlength="6000" bind:value={questionsText} placeholder={'Is the bonus guaranteed or discretionary?\nWhen do health benefits begin?\nHow is equity valued and vested?\nWhat is the deadline to respond?'}></textarea></label>
    <div class="offer-form-grid">
      <label>Your current decision
        <select bind:value={draft.decision}>
          <option value="undecided">Undecided</option><option value="negotiating">Considering negotiation</option><option value="accepted">Accepted</option><option value="declined">Declined</option>
        </select>
      </label>
    </div>
    <label>Decision notes<textarea rows="3" maxlength="5000" bind:value={draft.decisionNotes} placeholder="Record why you accepted, declined, or need more time. Keep negotiation points and commitments specific…"></textarea></label>
  </section>

  {#if data.postedCompensation.length}
    <section class="panel offer-section">
      <h2>Original posting compensation reference</h2>
      <p class="fine-print">Extracted from the job description. This is not the employer's offer and may not reflect the final approved terms.</p>
      <ul class="offer-reference-list">
        {#each data.postedCompensation as compensation}
          <li><strong>{compensation.raw}</strong><small>{compensation.currency} · {compensation.period} · {Math.round(compensation.confidence * 100)}% extraction confidence</small></li>
        {/each}
      </ul>
    </section>
  {/if}

  <section class="panel offer-section" aria-labelledby="offer-comparison-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">09 · COMPARE</p>
        <h2 id="offer-comparison-title">Other tracked offers</h2>
        <p>Comparison uses offer terms saved on other applications currently in the Offer stage. No salary or benefit values are inferred from a job posting.</p>
      </div>
      <Badge>{data.comparisons.length} tracked</Badge>
    </div>
    {#if data.comparisons.length > 1}
      <div class="offer-comparison-table-wrap">
        <table class="offer-comparison-table">
          <thead><tr><th>Role</th><th>Annualized base</th><th>Target annual cash</th><th>Sign-on (one-time)</th><th>Annual equity estimate</th><th>Benefits</th><th>Work setup</th><th>Your rating</th></tr></thead>
          <tbody>
            {#each data.comparisons as item (item.applicationId)}
              <tr class:offer-comparison-current={item.isCurrent}>
                <th scope="row">
                  <a href={'/offer-evaluation/' + encodeURIComponent(item.applicationId)}>{item.title}</a>
                  <small>{item.employerName}{item.isCurrent ? ' · Current offer' : ''}</small>
                </th>
                <td>{formatMoney(item.metrics.annualizedBasePay, item.metrics.currency)}<small>{item.metrics.annualizedBasePay === null ? 'Enter base pay' : 'Annualized'}</small></td>
                <td>{formatMoney(item.metrics.targetAnnualCash, item.metrics.currency)}</td>
                <td>{formatMoney(item.metrics.signingBonusOneTime, item.metrics.currency)}</td>
                <td>{formatMoney(item.metrics.annualEquityEstimate, item.metrics.currency)}</td>
                <td>
                  {item.evaluation.paidTimeOffDays === null ? 'PTO not entered' : item.evaluation.paidTimeOffDays + ' days PTO'}
                  <small>Health premium: {formatMoney(item.evaluation.employeeHealthPremiumMonthly, item.metrics.currency)}/mo</small>
                  <small>Retirement match: {item.evaluation.retirementMatchPercent === null ? 'Not entered' : item.evaluation.retirementMatchPercent + '%'}</small>
                </td>
                <td>{formatDecision(item.evaluation.workArrangement)}
                  <small>{item.evaluation.workLocation || 'Location not entered'}</small>
                  <small>{item.evaluation.commuteDaysPerWeek === null ? 'Commute days not entered' : item.evaluation.commuteDaysPerWeek + ' commute day(s)/week'}</small>
                </td>
                <td>{item.metrics.priorityScore === null ? 'Not rated' : item.metrics.priorityScore + '/100'}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if currencyDifference}
        <p class="fine-print">These offers use different currencies. Maxer displays each value in its recorded currency and does not convert exchange rates.</p>
      {/if}
      <p class="fine-print">Annual cash excludes one-time signing bonuses, equity, and benefits. Target bonus is not guaranteed. Equity is a user-entered estimate and should not be treated as cash compensation.</p>
    {:else}
      <p class="empty-hint">No other tracked applications are currently in the Offer stage. Save terms on another offer-stage application to compare them here.</p>
    {/if}
  </section>

  <div class="panel offer-save-panel">
    <div>
      <strong>Offer evaluation</strong>
      <p class="fine-print">Saved with this application · included in workspace export · removed when workspace data is deleted</p>
    </div>
    <button class="primary" type="button" onclick={saveEvaluation} disabled={saving}>{saving ? 'Saving…' : 'Save offer evaluation'}</button>
  </div>
</main>

<style>
  .offer-evaluation-page { display: grid; gap: 15px; }
  .offer-role-summary { display: grid; gap: 16px; }
  .offer-role-summary h2 { margin: 2px 0 4px; font-size: 20px; }
  .offer-role-summary p:not(.eyebrow) { margin: 0; color: var(--mx-muted); font-size: 12px; }
  .offer-summary-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .offer-summary-metrics div { display: grid; gap: 4px; min-width: 0; padding: 11px; border: 1px solid var(--mx-border); border-radius: 10px; }
  .offer-summary-metrics strong { font-size: 17px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .offer-summary-metrics span { color: var(--mx-muted); font-size: 10px; }
  .offer-section { display: grid; gap: 13px; }
  .offer-negotiation-gap { margin: 0; padding: 10px 12px; border: 1px solid var(--mx-border); border-radius: 10px; font-size: 12px; }
  .offer-negotiation-preview { display: grid; gap: 10px; padding: 13px; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface); }
  .offer-negotiation-preview h3 { margin: 0 0 4px; font-size: 14px; }
  .offer-negotiation-preview .section-heading p { margin: 0; color: var(--mx-muted); font-size: 11px; }
  .offer-negotiation-preview pre { max-height: 360px; overflow: auto; margin: 0; padding: 12px; border: 1px solid var(--mx-border); border-radius: 9px; background: var(--mx-surface); color: var(--mx-text); font: inherit; font-size: 12px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
  .section-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .section-heading h2 { margin: 2px 0 5px; font-size: 17px; }
  .section-heading p:not(.eyebrow) { margin: 0; max-width: 760px; color: var(--mx-muted); font-size: 11px; line-height: 1.55; }
  .offer-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 11px; }
  .offer-form-grid--three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .offer-hours-input { max-width: 300px; }
  .offer-calculation { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; padding: 11px; border: 1px solid var(--mx-border); border-radius: 11px; }
  .offer-calculation div { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 10px; }
  .offer-calculation span { color: var(--mx-muted); }
  .offer-calculation strong { font-size: 12px; font-variant-numeric: tabular-nums; text-align: right; }
  .offer-posting-reference { display: grid; gap: 5px; padding: 11px; border: 1px solid var(--mx-border); border-radius: 10px; }
  .offer-posting-reference h3 { margin: 0; font-size: 12px; }
  .offer-posting-reference p { margin: 0; color: var(--mx-muted); font-size: 10px; }
  .offer-posting-reference ul, .offer-reference-list { display: grid; gap: 6px; margin: 0; padding-left: 18px; font-size: 10px; }
  .offer-posting-reference small, .offer-reference-list small { display: block; color: var(--mx-muted); font-size: 9px; }
  .offer-priority-score { display: grid; flex: 0 0 auto; justify-items: center; gap: 2px; min-width: 90px; padding: 7px 10px; border: 1px solid var(--mx-border); border-radius: 10px; }
  .offer-priority-score strong { font-size: 20px; font-variant-numeric: tabular-nums; }
  .offer-priority-score span { color: var(--mx-muted); font-size: 9px; text-align: center; }
  .offer-priority-list { display: grid; gap: 9px; }
  .offer-priority-row { display: grid; gap: 8px; padding: 11px; border: 1px solid var(--mx-border); border-radius: 10px; }
  .offer-priority-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 11px; }
  .offer-priority-heading small { color: var(--mx-muted); font-size: 9px; }
  .offer-priority-controls { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .offer-checklist { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px 14px; }
  .offer-checklist :global(.check-option) { align-items: flex-start; }
  .offer-comparison-table-wrap { overflow-x: auto; }
  .offer-comparison-table { width: 100%; border-collapse: collapse; font-size: 10px; }
  .offer-comparison-table th, .offer-comparison-table td { padding: 9px 8px; border-bottom: 1px solid var(--mx-border); text-align: left; white-space: nowrap; }
  .offer-comparison-table thead th { color: var(--mx-muted); font-size: 9px; font-weight: 650; }
  .offer-comparison-table tbody th { min-width: 170px; font-weight: 650; white-space: normal; }
  .offer-comparison-table tbody th a { color: var(--mx-text); text-decoration: underline; text-underline-offset: 2px; }
  .offer-comparison-table small { display: block; margin-top: 3px; color: var(--mx-muted); font-size: 9px; font-weight: 400; }
  .offer-comparison-current { background: var(--mx-surface-raised, var(--mx-surface)); }
  .offer-save-panel { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .offer-save-panel p { margin: 4px 0 0; }
  @media (max-width: 700px) {
    .offer-form-grid, .offer-form-grid--three, .offer-checklist, .offer-summary-metrics, .offer-calculation { grid-template-columns: minmax(0, 1fr); }
    .offer-role-summary { gap: 12px; }
    .offer-save-panel { align-items: stretch; flex-direction: column; }
    .offer-save-panel button { width: 100%; }
  }
</style>
