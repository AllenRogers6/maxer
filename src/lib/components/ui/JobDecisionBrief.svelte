<script lang="ts">
  import { parseJobContent } from '#lib/job-content.js';
  import { buildJobDecisionBrief } from '#lib/job-decision-brief.js';
  import { buildJobPayContext, type JobPayBenchmark, type NormalizedJobPayRange } from '#lib/job-pay-context.js';

  type DecisionJob = {
    id: string;
    title: string;
    employerName: string;
    locationText: string | null;
    employmentType: string | null;
    workArrangement: string | null;
    payMinCents: number | null;
    payMaxCents: number | null;
    payPeriod: string | null;
    currency: string | null;
    descriptionText: string | null;
    postedAt: string | null;
    status: 'active' | 'stale' | 'closed' | 'unknown';
    lastSeenAt: string;
    lastVerifiedAt: string | null;
    score: number | null;
    breakdownJson: string | null;
    requirementMatchesJson: string | null;
  };

  export let job: DecisionJob;
  export let matchFactors: Array<{ label: string; score: number; max: number }> = [];
  export let marketBenchmark: JobPayBenchmark | null = null;
  export let marketDataAvailable = false;

  $: parsed = parseJobContent(job.descriptionText, { title: job.title });
  $: brief = buildJobDecisionBrief({
    matchScore: job.score,
    breakdownJson: job.breakdownJson,
    requirementMatchesJson: job.requirementMatchesJson,
    parsed
  });
  $: strongestMatchFactors = matchFactors.filter((factor) => factor.label !== 'Match confidence')
    .toSorted((left, right) => right.score / right.max - left.score / left.max)
    .slice(0, 4);
  $: payContext = buildJobPayContext({
    structured: {
      minCents: job.payMinCents,
      maxCents: job.payMaxCents,
      currency: job.currency,
      period: job.payPeriod
    },
    extracted: parsed.salaries,
    benchmark: marketBenchmark
  });
  $: workArrangement = job.workArrangement ||
    (parsed.logistics.workArrangement !== 'unspecified' ? parsed.logistics.workArrangement : null);

  function dateLabel(value: string | null): string {
    if (!value) return 'Not recorded';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
  }

  function dateOnlyLabel(value: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return dateLabel(value);
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleDateString();
  }

  function formatCents(cents: number | null, currency: string | null): string {
    if (cents === null) return 'Not disclosed';
    const amount = cents / 100;
    if (currency && /^[A-Z]{3}$/.test(currency)) {
      try {
        return new Intl.NumberFormat(undefined, {
          style: 'currency',
          currency,
          maximumFractionDigits: 0
        }).format(amount);
      } catch {
        // Fall through to a numeric label when the currency is not supported by Intl.
      }
    }
    return amount.toLocaleString(undefined, { maximumFractionDigits: 0 }) +
      (currency ? ' ' + currency : '');
  }

  function payRangeLabel(range: NormalizedJobPayRange, annualized = false, periodOverride?: string): string {
    const min = annualized ? range.annualizedMinCents : range.min;
    const max = annualized ? range.annualizedMaxCents : range.max;
    const currency = range.currency;
    const minLabel = formatCents(min, currency);
    const maxLabel = formatCents(max, currency);
    const amount = min === null ? 'Up to ' + maxLabel
      : max === null ? 'From ' + minLabel
        : min === max ? minLabel : minLabel + '–' + maxLabel;
    const period = periodOverride ?? range.period;
    return annualized ? amount + ' per year' : amount +
      (period === 'unknown' ? '' : ' per ' + period);
  }

  function payPositionLabel(position: 'below' | 'overlaps' | 'above'): string {
    if (position === 'below') return 'below';
    if (position === 'above') return 'above';
    return 'overlaps';
  }

  function payDifferenceLabel(value: number): string {
    return (value > 0 ? '+' : '') + value.toFixed(1) + '%';
  }

</script>

<section class="job-decision-brief" aria-labelledby="job-decision-brief-title">
  <div class="decision-brief-heading">
    <div>
      <p class="eyebrow">JOB DECISION BRIEF</p>
      <h3 id="job-decision-brief-title">What the current evidence says</h3>
      <p>One view of the existing match, extracted requirements, pay details, and listing freshness. This does not create a second score.</p>
    </div>
    <span class="decision-brief-score">
      <strong>{brief.matchScore ?? '—'}</strong>
      <small>{brief.matchScore === null ? 'Match unavailable' : 'Existing match / 100'}</small>
    </span>
  </div>

  <div class="decision-brief-grid">
    <article class="decision-brief-card">
      <h4>Profile alignment</h4>
      {#if brief.matchConfidence !== null}
        <p class="decision-brief-confidence">Match evidence confidence <strong>{brief.matchConfidence}%</strong></p>
        <p class="decision-brief-note">This reflects the candidate evidence available to Maxer’s existing matching process. It is not a measure of employer legitimacy or listing accuracy.</p>
      {:else}
        <p class="decision-brief-note">Match confidence is not available for this posting.</p>
      {/if}
      {#if brief.qualificationSummary}
        <div class="decision-brief-counts">
          <span><strong>{brief.qualificationSummary.requiredMatched}</strong> required signals found</span>
          <span><strong>{brief.qualificationSummary.requiredNotFound}</strong> not located</span>
          <span><strong>{brief.qualificationSummary.requiredUnknown}</strong> need profile evidence</span>
        </div>
      {:else}
        <p class="decision-brief-note">No saved qualification breakdown is available. Missing match data is not treated as a failed qualification.</p>
      {/if}
      {#if strongestMatchFactors.length}
        <h5>Strongest existing match signals</h5>
        <ul class="decision-brief-factor-list">
          {#each strongestMatchFactors as factor}
            <li><span>{factor.label}</span><strong>{Math.round(factor.score)}/{factor.max}</strong></li>
          {/each}
        </ul>
      {/if}
      {#if brief.strengths.length}
        <h5>Evidence located in your confirmed profile</h5>
        <ul class="decision-brief-list">
          {#each brief.strengths as item}
            <li>
              <span class="decision-brief-status decision-brief-status--matched">Found</span>
              <span>{item.requirement}<small>{item.importance === 'must' ? 'Required' : item.importance === 'should' ? 'Preferred' : 'Nice to have'} · {Math.round(item.confidence * 100)}% extraction confidence</small></span>
            </li>
          {/each}
        </ul>
      {/if}
    </article>

    <article class="decision-brief-card">
      <h4>Required items to resolve</h4>
      {#if brief.requirementsToReview.length}
        <p class="decision-brief-note">These are not confirmed in the current profile evidence. A “not located” result does not prove that you lack the qualification.</p>
        <ul class="decision-brief-list">
          {#each brief.requirementsToReview as item}
            <li>
              <span class={'decision-brief-status ' + (item.status === 'unknown' ? 'decision-brief-status--unknown' : 'decision-brief-status--review')}>
                {item.status === 'unknown' ? 'Unknown' : 'Not located'}
              </span>
              <span>{item.requirement}<small>{item.category.replaceAll('_', ' ')} · {Math.round(item.confidence * 100)}% extraction confidence{item.hardKnockout ? ' · flagged as critical' : ''}</small></span>
            </li>
          {/each}
        </ul>
      {:else if brief.qualificationSummary}
        <p class="decision-brief-note">No required qualification gap is currently flagged in the saved match evidence. Verify each must-have against the original posting.</p>
      {:else}
        <p class="decision-brief-note">There is not enough saved match evidence to identify required gaps.</p>
      {/if}
    </article>

    <article class="decision-brief-card">
      <h4>Compensation and benefits</h4>
      {#if payContext.ranges.length}
        <ul class="decision-brief-list decision-brief-list--plain decision-brief-pay-ranges">
          {#each payContext.ranges as range}
            <li>
              <span>
                <strong>{range.source === 'structured' ? payRangeLabel(range) : range.raw}</strong>
                <small>{range.source === 'structured' ? 'Structured posting pay' : 'Description text'}{range.confidence !== undefined ? ' · ' + Math.round(range.confidence * 100) + '% extraction confidence' : ''}{range.bonus ? ' · bonus / variable pay' : ''}{range.equity ? ' · equity may be included' : ''}</small>
                {#if range.annualizedMinCents !== null || range.annualizedMaxCents !== null}
                  <small>Annualized full-time equivalent: <strong>{payRangeLabel(range, true)}</strong></small>
                  {#if range.hourlyEquivalentMinCents !== null || range.hourlyEquivalentMaxCents !== null}
                    <small>Hourly equivalent: {payRangeLabel({ ...range, min: range.hourlyEquivalentMinCents, max: range.hourlyEquivalentMaxCents, annualizedMinCents: null, annualizedMaxCents: null }, false, 'hour')}</small>
                  {/if}
                  <small>Assumption: {range.annualizationBasis}. This is a comparison estimate, not promised annual earnings.</small>
                {:else}
                  <small>Not annualized: the currency or pay period is ambiguous or unsupported.</small>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="decision-brief-note">No reliable pay range was identified. This does not mean the role is unpaid; confirm base compensation and variable pay with the employer.</p>
      {/if}

      {#if payContext.benchmark}
        <div class="decision-brief-pay-benchmark">
          <h5>U.S. national occupation context · {payContext.benchmark.title}</h5>
          {#if payContext.benchmark.medianAnnualWage !== null}
            <p><strong>{formatCents(Math.round(payContext.benchmark.medianAnnualWage * 100), 'USD')}</strong> BLS median annual wage</p>
            {#if payContext.comparison}
              <p>The comparable posted base-pay midpoint is <strong>{payPositionLabel(payContext.comparison.position)} the national median</strong> ({payDifferenceLabel(payContext.comparison.differencePercent)}).</p>
            {:else}
              <p class="decision-brief-note">No direct comparison is shown because there is no complete, annualizable USD base-pay range. Variable pay and other currencies are excluded.</p>
            {/if}
          {:else}
            <p class="decision-brief-note">The BLS occupation match has no median wage value in the cached dataset.</p>
          {/if}
          <p class="decision-brief-note">{payContext.benchmark.annualOpenings.toLocaleString()} projected annual openings · {payContext.benchmark.growthPercent === null ? 'growth unavailable' : payContext.benchmark.growthPercent.toFixed(1) + '% projected employment growth'}.</p>
          <p class="decision-brief-note">BLS national data; employment reference {payContext.benchmark.employmentReferencePeriod}. Projections page published {dateOnlyLabel(payContext.benchmark.publishedAt)}. This is not a local wage estimate or a forecast for this employer.</p>
          {#if payContext.benchmark.stale}
            <p class="decision-brief-note">The cached BLS snapshot is stale and may need refreshing.</p>
          {/if}
          {#if payContext.benchmark.sourceUrl}
            <p><a href={payContext.benchmark.sourceUrl} target="_blank" rel="noopener noreferrer">Open BLS occupation projection source</a></p>
          {/if}
        </div>
      {:else if marketDataAvailable}
        <p class="decision-brief-note">No exact BLS occupation-title match was found for this posting. Maxer does not guess a related occupation or substitute an unrelated national wage benchmark.</p>
      {/if}

      <h5>Benefits identified in the description</h5>
      {#if parsed.benefitDetails.length}
        <ul class="decision-brief-list decision-brief-list--plain">
          {#each parsed.benefitDetails.slice(0, 6) as benefit}
            <li><span>{benefit.text}<small>{benefit.tags.map((tag) => tag.replaceAll('-', ' ')).join(' · ')} · {Math.round(benefit.confidence * 100)}% extraction confidence</small></span></li>
          {/each}
        </ul>
      {:else if parsed.benefits.length}
        <ul class="decision-brief-list decision-brief-list--plain">
          {#each parsed.benefits.slice(0, 6) as benefit}
            <li><span>{benefit}</span></li>
          {/each}
        </ul>
      {:else}
        <p class="decision-brief-note">No benefits were clearly extracted. Review the original posting for details.</p>
      {/if}
    </article>

    <article class="decision-brief-card">
      <h4>Work arrangement and practical terms</h4>
      <dl class="decision-brief-facts">
        <div><dt>Location</dt><dd>{job.locationText ?? (parsed.logistics.locations.join(', ') || 'Not disclosed')}</dd></div>
        <div><dt>Work arrangement</dt><dd>{workArrangement ?? 'Not specified'}</dd></div>
        <div><dt>Employment type</dt><dd>{job.employmentType ?? (parsed.logistics.employmentTypes.join(', ') || 'Not specified')}</dd></div>
        {#if parsed.logistics.shift}<div><dt>Schedule</dt><dd>{parsed.logistics.shift}</dd></div>{/if}
        {#if parsed.logistics.travelPercent !== null}<div><dt>Travel</dt><dd>{parsed.logistics.travelPercent}%</dd></div>{/if}
        {#if parsed.logistics.visaSponsorship !== 'unspecified'}<div><dt>Visa sponsorship</dt><dd>{parsed.logistics.visaSponsorship}</dd></div>{/if}
        {#if parsed.logistics.relocation !== null}<div><dt>Relocation</dt><dd>{parsed.logistics.relocation ? 'Required or available' : 'Not indicated'}</dd></div>{/if}
        {#if parsed.logistics.onCall !== null}<div><dt>On-call</dt><dd>{parsed.logistics.onCall ? 'Yes' : 'No'}</dd></div>{/if}
      </dl>
    </article>
  </div>

  <div class="decision-brief-data">
    <div>
      <h4>Listing and extraction quality</h4>
      <p>Posting record: <strong>{job.status}</strong> · Last seen: <strong>{dateLabel(job.lastSeenAt)}</strong> · Last verified: <strong>{dateLabel(job.lastVerifiedAt)}</strong></p>
      <p>{brief.extractedSignalCount} structured description signals · parser {brief.parserVersion}</p>
      {#if brief.extractionDiagnostics.length}
        <ul>{#each brief.extractionDiagnostics as diagnostic}<li>{diagnostic}</li>{/each}</ul>
      {:else}
        <p class="decision-brief-note">No parser diagnostics were recorded. This does not independently verify the employer, listing, or completeness of the description.</p>
      {/if}
    </div>
    <div>
      <h4>Before deciding</h4>
      <ul>
        <li>Confirm the opening and application destination through the employer’s official careers site.</li>
        <li>Resolve important unknowns against your actual experience, not only the text in your resume.</li>
        <li>Confirm pay, schedule, benefits, and eligibility details directly with the employer.</li>
      </ul>
    </div>
  </div>
</section>

<style>
  .job-decision-brief {
    display: grid;
    gap: 13px;
    margin: 0 0 16px;
    padding: 15px;
    border: 1px solid var(--mx-border);
    border-radius: var(--mx-radius-card, 14px);
    background: var(--mx-surface);
  }
  .decision-brief-heading {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 14px;
  }
  .decision-brief-heading h3 { margin: 2px 0 5px; font-size: 16px; }
  .decision-brief-heading p:not(.eyebrow) { margin: 0; color: var(--mx-muted); font-size: 11px; line-height: 1.55; }
  .decision-brief-score {
    display: grid;
    flex: 0 0 auto;
    justify-items: center;
    gap: 2px;
    min-width: 72px;
    padding: 8px 10px;
    border: 1px solid var(--mx-border);
    border-radius: 11px;
    background: var(--mx-surface-raised, var(--mx-surface));
  }
  .decision-brief-score strong { font-size: 24px; line-height: 1; font-variant-numeric: tabular-nums; }
  .decision-brief-score small { color: var(--mx-muted); font-size: 9px; text-align: center; }
  .decision-brief-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .decision-brief-card { min-width: 0; padding: 12px; border: 1px solid var(--mx-border); border-radius: 11px; background: var(--mx-surface-raised, var(--mx-surface)); }
  .decision-brief-card h4, .decision-brief-data h4 { margin: 0 0 9px; font-size: 12px; }
  .decision-brief-card h5 { margin: 12px 0 7px; font-size: 10px; }
  .decision-brief-confidence { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 0 0 5px; font-size: 10px; }
  .decision-brief-confidence strong { font-size: 15px; font-variant-numeric: tabular-nums; }
  .decision-brief-note { margin: 0; color: var(--mx-muted); font-size: 10px; line-height: 1.55; }
  .decision-brief-counts { display: grid; gap: 4px; margin-top: 9px; color: var(--mx-muted); font-size: 10px; }
  .decision-brief-counts strong { color: var(--mx-text); font-variant-numeric: tabular-nums; }
  .decision-brief-list { display: grid; gap: 8px; margin: 8px 0 0; padding: 0; list-style: none; }
  .decision-brief-list li { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: 7px; font-size: 10px; line-height: 1.45; }
  .decision-brief-list li > span:last-child { min-width: 0; overflow-wrap: anywhere; }
  .decision-brief-list small { display: block; margin-top: 2px; color: var(--mx-muted); font-size: 9px; }
  .decision-brief-list--plain li { display: block; }
  .decision-brief-pay-ranges { margin-bottom: 9px; }
  .decision-brief-pay-ranges li { padding-bottom: 8px; border-bottom: 1px solid var(--mx-border); }
  .decision-brief-pay-ranges li:last-child { border-bottom: 0; }
  .decision-brief-pay-ranges small { line-height: 1.5; }
  .decision-brief-pay-benchmark { display: grid; gap: 5px; margin-top: 8px; padding: 9px; border: 1px solid var(--mx-border); border-radius: 9px; background: var(--mx-surface); }
  .decision-brief-pay-benchmark h5 { margin: 0; }
  .decision-brief-pay-benchmark p { margin: 0; color: var(--mx-muted); font-size: 10px; line-height: 1.5; }
  .decision-brief-pay-benchmark p strong { color: var(--mx-text); }
  .decision-brief-pay-benchmark a { color: var(--mx-accent); font-size: 10px; font-weight: 650; }
  .decision-brief-factor-list { display: grid; gap: 5px; margin: 8px 0 0; padding: 0; list-style: none; }
  .decision-brief-factor-list li { display: flex; justify-content: space-between; gap: 8px; color: var(--mx-muted); font-size: 10px; }
  .decision-brief-factor-list strong { color: var(--mx-text); font-variant-numeric: tabular-nums; }
  .decision-brief-status { align-self: start; padding: 2px 5px; border-radius: 5px; background: var(--mx-surface); color: var(--mx-muted); font-size: 8px; font-weight: 700; text-transform: uppercase; white-space: nowrap; }
  .decision-brief-status--matched { color: var(--mx-success, var(--mx-text)); }
  .decision-brief-status--review { color: var(--mx-warning, var(--mx-text)); }
  .decision-brief-status--unknown { color: var(--mx-muted); }
  .decision-brief-facts { display: grid; gap: 7px; margin: 0; }
  .decision-brief-facts div { display: grid; grid-template-columns: 108px minmax(0, 1fr); gap: 8px; font-size: 10px; }
  .decision-brief-facts dt { color: var(--mx-muted); }
  .decision-brief-facts dd { margin: 0; overflow-wrap: anywhere; }
  .decision-brief-data { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; padding-top: 11px; border-top: 1px solid var(--mx-border); }
  .decision-brief-data p, .decision-brief-data li { margin: 0 0 5px; color: var(--mx-muted); font-size: 10px; line-height: 1.5; }
  .decision-brief-data p strong { color: var(--mx-text); font-weight: 600; }
  .decision-brief-data ul { margin: 5px 0 0; padding-left: 17px; }
  @media (max-width: 720px) {
    .decision-brief-grid, .decision-brief-data { grid-template-columns: minmax(0, 1fr); }
  }
  @media (max-width: 430px) {
    .decision-brief-heading { gap: 8px; }
    .decision-brief-score { min-width: 60px; }
    .decision-brief-facts div { grid-template-columns: 92px minmax(0, 1fr); }
  }
</style>
