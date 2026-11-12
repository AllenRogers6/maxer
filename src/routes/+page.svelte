<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';
  export let data: PageData;
  let password = '';
  let authError = '';
  let working = false;
  let notice = '';
  let sourceKind: 'greenhouse' | 'lever' = 'greenhouse';
  let sourceName = '';
  let sourceIdentifier = '';
  let manualTitle = '';
  let manualEmployer = '';
  let manualLocation = '';
  let manualUrl = '';
  let filterQuery = data.searchFilters.query;
  let filterLocation = data.searchFilters.location;
  let filterEmploymentType = data.searchFilters.employmentType;
  let filterWorkArrangement = data.searchFilters.workArrangement;
  let filterSourceId = data.searchFilters.sourceId;
  let filterPostedDays = data.searchFilters.postedWithinDays?.toString() ?? '';
  let filterSort = data.searchFilters.sort;
  let filterPageSize = String(data.searchFilters.pageSize);
  let filterMinScore = String(data.searchFilters.minScore ?? 0);
  let filterDescription = data.searchFilters.hasDescription ? '1' : '';
  let presetName = '';
  let selectedPresetId = data.presets[0]?.id ?? '';
  let presetNotice = '';

  $: filterQuery = data.searchFilters.query;
  $: filterLocation = data.searchFilters.location;
  $: filterEmploymentType = data.searchFilters.employmentType;
  $: filterWorkArrangement = data.searchFilters.workArrangement;
  $: filterSourceId = data.searchFilters.sourceId;
  $: filterPostedDays = data.searchFilters.postedWithinDays?.toString() ?? '';
  $: filterSort = data.searchFilters.sort;
  $: filterPageSize = String(data.searchFilters.pageSize);
  $: filterMinScore = String(data.searchFilters.minScore ?? 0);
  $: filterDescription = data.searchFilters.hasDescription ? '1' : '';

  function suggestionHref(query: string): string {
    const params = new URLSearchParams();
    params.set('q', query);
    if (filterLocation) params.set('location', filterLocation);
    return '/?' + params.toString();
  }

  async function saveSearchPreset() {
    presetNotice = '';
    if (!presetName.trim()) { presetNotice = 'Enter a name for this preset.'; return; }
    try {
      const response = await fetch('/api/search-presets', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: presetName,
          filters: {
            query: filterQuery, location: filterLocation, employmentType: filterEmploymentType,
            workArrangement: filterWorkArrangement, sourceId: filterSourceId,
            postedWithinDays: filterPostedDays ? Number(filterPostedDays) : null,
            sort: filterSort, pageSize: Number(filterPageSize), minScore: Number(filterMinScore), hasDescription: filterDescription === '1'
          }
        })
      });
      const result = await response.json() as { preset?: { id: string; name: string }; error?: string };
      if (!response.ok || !result.preset) throw new Error(result.error ?? 'Preset could not be saved.');
      presetName = '';
      presetNotice = 'Preset saved.';
      await invalidateAll();
      selectedPresetId = result.preset.id;
    } catch (error) {
      presetNotice = error instanceof Error ? error.message : 'Preset could not be saved.';
    }
  }

  async function loadSearchPreset() {
    if (!selectedPresetId) return;
    presetNotice = '';
    try {
      const response = await fetch('/api/search-presets/' + encodeURIComponent(selectedPresetId), { method: 'POST', headers: { 'accept': 'application/json' } });
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) throw new Error(response.status === 404 ? 'Preset load endpoint was not found. Refresh Maxer and try again.' : 'The server returned an unexpected response while loading this preset.');
      const result = await response.json() as { preferences?: { filters?: Record<string, unknown> }; error?: string };
      const filters = result.preferences?.filters;
      if (!response.ok || !filters) throw new Error(result.error ?? 'Preset could not be loaded.');
      const params = new URLSearchParams();
      if (typeof filters.query === 'string' && filters.query) params.set('q', filters.query);
      if (typeof filters.location === 'string' && filters.location) params.set('location', filters.location);
      if (typeof filters.employmentType === 'string' && filters.employmentType) params.set('type', filters.employmentType);
      if (typeof filters.workArrangement === 'string' && filters.workArrangement) params.set('work', filters.workArrangement);
      if (typeof filters.sourceId === 'string' && filters.sourceId) params.set('source', filters.sourceId);
      if (typeof filters.postedWithinDays === 'number') params.set('posted', String(filters.postedWithinDays));
      if (typeof filters.sort === 'string' && filters.sort !== 'relevance') params.set('sort', filters.sort);
      if (typeof filters.pageSize === 'number') params.set('pageSize', String(filters.pageSize));
      if (typeof filters.minScore === 'number' && filters.minScore > 0) params.set('score', String(filters.minScore));
      if (filters.hasDescription === true) params.set('description', '1');
      location.assign(params.size ? '/?' + params.toString() : '/');
    } catch (error) {
      presetNotice = error instanceof Error ? error.message : 'Preset could not be loaded.';
    }
  }

  function externalJobSearch(provider: 'indeed' | 'linkedin' | 'ziprecruiter'): string {
    const preferences = data.preferences;
    const query = filterQuery || preferences?.searchQuery || preferences?.targetTitles.join(' OR ') || '';
    const location = filterLocation || preferences?.locationLabel || '';
    if (provider === 'indeed') {
      const url = new URL('https://www.indeed.com/jobs');
      if (query) url.searchParams.set('q', query);
      if (location) url.searchParams.set('l', location);
      return url.toString();
    }
    if (provider === 'linkedin') {
      const url = new URL('https://www.linkedin.com/jobs/search/');
      if (query) url.searchParams.set('keywords', query);
      if (location) url.searchParams.set('location', location);
      return url.toString();
    }
    const url = new URL('https://www.ziprecruiter.com/jobs-search');
    if (query) url.searchParams.set('search', query);
    if (location) url.searchParams.set('location', location);
    return url.toString();
  }

  function formatHourlyPay(job: PageData['jobs'][number]): string | null {
    if (job.payPeriod !== 'hour' || job.currency !== 'USD'
      || !Number.isSafeInteger(job.payMinCents) || !Number.isSafeInteger(job.payMaxCents)
      || job.payMinCents === null || job.payMaxCents === null
      || job.payMinCents < 0 || job.payMaxCents < job.payMinCents) return null;

    const format = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
    return format.format(job.payMinCents / 100) + '–' + format.format(job.payMaxCents / 100) + ' per hour';
  }


  function descriptionSections(value: string): Array<{ heading: string; paragraphs: string[]; bullets: string[] }> {
    const headingPattern = /^(overview|about (?:the )?(?:role|job|company)|responsibilities|what you(?:'|’)ll do|duties|requirements|qualifications|what we(?:'|’)re looking for|nice to have|preferred qualifications|benefits|perks|how to apply|application process)\s*:?[\s]*$/i;
    const lines = value.replace(/\r/g, '').split('\n').map((line) => line.trim()).filter(Boolean);
    const sections: Array<{ heading: string; paragraphs: string[]; bullets: string[] }> = [];
    let current = { heading: 'Overview', paragraphs: [] as string[], bullets: [] as string[] };
    let recognized = false;
    const push = () => { if (current.paragraphs.length || current.bullets.length) sections.push(current); };
    for (const line of lines) {
      const heading = line.replace(/^#+\s*/, '').replace(/:$/, '').trim();
      if (headingPattern.test(heading)) {
        push();
        current = { heading: heading.replace(/\b\w/g, (letter) => letter.toUpperCase()), paragraphs: [], bullets: [] };
        recognized = true;
      } else if (/^(?:[-*•▪‣]|\d+[.)])\s+/.test(line)) {
        current.bullets.push(line.replace(/^(?:[-*•▪‣]|\d+[.)])\s+/, ''));
      } else {
        current.paragraphs.push(line.replace(/^#+\s*/, ''));
      }
    }
    push();
    return recognized ? sections : [{ heading: 'Job description', paragraphs: lines, bullets: [] }];
  }

  function paginationPages(): number[] {
    const total = data.searchResults.pageCount;
    const current = data.searchResults.page;
    return Array.from({ length: total }, (_, index) => index + 1)
      .filter((page) => page === 1 || page === total || Math.abs(page - current) <= 1);
  }

  const MATCH_FACTORS = [
    { key: 'entryLevel', label: 'Experience level', max: 14 },
    { key: 'stability', label: 'Employment stability', max: 10 },
    { key: 'location', label: 'Location fit', max: 10 },
    { key: 'education', label: 'Education requirements', max: 8 },
    { key: 'employmentType', label: 'Employment type', max: 8 },
    { key: 'pay', label: 'Pay fit', max: 10 },
    { key: 'freshness', label: 'Posting freshness', max: 6 },
    { key: 'targetRole', label: 'Target role', max: 14 },
    { key: 'resumeSkills', label: 'Resume skill alignment', max: 14 },
    { key: 'preferredKeywords', label: 'Preferred keywords', max: 6 }
  ] as const;

  function matchReasons(value: string | null): string[] {
    try {
      const parsed: unknown = JSON.parse(value ?? '[]');
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 20) : [];
    } catch { return []; }
  }

  function matchFactors(value: string | null): Array<{ label: string; score: number; max: number }> {
    try {
      const parsed: unknown = JSON.parse(value ?? '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
      const scores = parsed as Record<string, unknown>;
      return MATCH_FACTORS.flatMap((factor) => {
        const score = scores[factor.key];
        return typeof score === 'number' && Number.isFinite(score)
          ? [{ label: factor.label, score: Math.max(0, Math.min(factor.max, score)), max: factor.max }]
          : [];
      });
    } catch { return []; }
  }

  function formatDateTime(value: string | null): string {
    if (!value) return 'Not provided';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
  }

  function freshnessLabel(value: string | null): string {
    if (!value) return 'Not verified yet';
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return 'Unknown';
    const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return minutes + ' min ago';
    const hours = Math.floor(minutes / 60);
    if (hours < 48) return hours + ' hr ago';
    const days = Math.floor(hours / 24);
    if (days < 30) return days + ' days ago';
    return new Date(time).toLocaleDateString();
  }

  async function submitAuth(event: SubmitEvent) {
    event.preventDefault();
    authError = '';
    working = true;
    try {
      const response = await fetch(data.initialized ? '/api/auth/login' : '/api/auth/setup', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Authentication failed.');
      location.reload();
    } catch (error) {
      authError = error instanceof Error ? error.message : 'Authentication failed.';
    } finally { working = false; }
  }

  async function runSearch() {
    notice = 'Searching all enabled job sources…';
    working = true;
    try {
      const response = await fetch('/api/searches', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          searchQuery: filterQuery,
          locationLabel: filterLocation || data.preferences?.locationLabel || ''
        })
      });
      const result = await response.json() as {
        sourceCount: number;
        successfulSourceCount: number;
        failedSourceCount: number;
        resultCount: number;
        uniqueResultCount: number;
        status: string;
        sourceResults: Array<{ sourceName: string; status: 'success' | 'failed'; error: string | null }>;
        error?: string;
      };
      if (!response.ok) throw new Error(result.error ?? 'Search failed.');
      if (result.sourceCount === 0) {
        notice = data.sources.length === 0
          ? 'No job sources are configured yet. Add supported employer boards or enable a public feed.'
          : 'All configured job sources are disabled. Enable at least one source before searching.';
      } else if (result.status === 'cancelled') {
        notice = 'Search stopped because the local account changed. No results from this run were saved.';
      } else if (result.status === 'failed') {
        const failures = result.sourceResults.filter((source) => source.status === 'failed');
        notice = 'All ' + result.sourceCount + ' enabled sources failed. ' + failures.map((source) => source.sourceName).join(', ') + '. Check source permissions and health details.';
      } else if (result.failedSourceCount > 0) {
        const failedNames = result.sourceResults
          .filter((source) => source.status === 'failed')
          .map((source) => source.sourceName);
        notice = 'Partial results: ' + result.uniqueResultCount.toLocaleString() + ' unique postings kept from '
          + result.successfulSourceCount + ' of ' + result.sourceCount + ' sources. Failed: '
          + failedNames.slice(0, 4).join(', ') + (failedNames.length > 4 ? ', and ' + (failedNames.length - 4) + ' more' : '')
          + '. Successful source results were retained.';
      } else {
        notice = 'Search complete: ' + result.uniqueResultCount.toLocaleString() + ' unique postings from '
          + result.successfulSourceCount + ' enabled sources.';
      }
      await invalidateAll();
    } catch (error) {
      notice = error instanceof Error ? error.message : 'Search failed.';
    } finally { working = false; }
  }

  async function addSource(event: SubmitEvent) {
    event.preventDefault();
    working = true;
    try {
      const response = await fetch('/api/sources', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: sourceKind, displayName: sourceName, identifier: sourceIdentifier })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not add source.');
      location.reload();
    } catch (error) {
      notice = error instanceof Error ? error.message : 'Could not add source.';
    } finally { working = false; }
  }

  async function addManualJob(event: SubmitEvent) {
    event.preventDefault();
    working = true;
    try {
      const response = await fetch('/api/jobs', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: manualTitle, employerName: manualEmployer, locationText: manualLocation, url: manualUrl })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not save job.');
      location.reload();
    } catch (error) {
      notice = error instanceof Error ? error.message : 'Could not save job.';
    } finally { working = false; }
  }

  function paginationHref(page: number): string {
    const params = new URLSearchParams();
    const filters = data.searchFilters;
    if (filters.query) params.set('q', filters.query);
    if (filters.location) params.set('location', filters.location);
    if (filters.employmentType) params.set('type', filters.employmentType);
    if (filters.workArrangement) params.set('work', filters.workArrangement);
    if (filters.sourceId) params.set('source', filters.sourceId);
    if (filters.postedWithinDays !== null) params.set('posted', String(filters.postedWithinDays));
    if (filters.sort !== 'relevance') params.set('sort', filters.sort);
    if (filters.minScore && filters.minScore > 0) params.set('score', String(filters.minScore));
    if (filters.hasDescription) params.set('description', '1');
    params.set('page', String(page));
    params.set('pageSize', String(filters.pageSize));
    return '/?' + params.toString();
  }

  async function setDisposition(id: string, state: 'saved' | 'hidden' | 'seen') {
    const response = await fetch('/api/jobs/' + id + '/disposition', {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state })
    });
    if (response.ok) location.reload();
    else notice = 'Could not update this job.';
  }

  async function trackApplication(id: string) {
    const response = await fetch('/api/applications', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jobId: id })
    });
    if (response.ok) location.href = '/applications';
    else {
      const result = await response.json();
      notice = result.error ?? 'Could not create application tracker.';
    }
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.reload();
  }
</script>

{#if !data.authenticated}
  <main class="auth-shell">
    <section class="auth-card">
      <div class="brand-mark">M</div>
      <p class="eyebrow">PRIVATE JOB SEARCH WORKSPACE</p>
      <h1>{data.initialized ? 'Welcome back' : 'Set up Maxer'}</h1>
      <p class="muted">{data.initialized ? 'Unlock your local job-search workspace.' : 'Create the local owner password. Maxer does not create an online account.'}</p>
      <form onsubmit={submitAuth}>
        <label for="password">{data.initialized ? 'Password' : 'Create a password'}</label>
        <input id="password" type="password" bind:value={password} minlength={data.initialized ? 1 : 12} maxlength="1024" autocomplete={data.initialized ? 'current-password' : 'new-password'} required />
        {#if !data.initialized}<small>Use at least 12 characters.</small>{/if}
        {#if authError}<p class="error" role="alert">{authError}</p>{/if}
        <button class="primary full" type="submit" disabled={working}>{working ? 'Please wait…' : data.initialized ? 'Unlock Maxer' : 'Create local account'}</button>
      </form>
      <p class="fine-print">Your data stays in your local Maxer data directory unless you explicitly use an external service.</p>
    </section>
  </main>
{:else}
  <div class="app-shell">
      <main class="content">
      <section class="page-heading">
        <div><p class="eyebrow">YOUR SEARCH WORKSPACE</p><h1>Find your next job.</h1><p class="muted">Relevant openings, ranked transparently. Your job data stays on this device.</p></div>
        <button class="primary" onclick={runSearch} disabled={working}>{working ? 'Searching…' : 'Run search'}</button>
      </section>
      {#if notice}<p class="notice" role="status">{notice}</p>{/if}
      <section class="panel">
        <div class="section-heading">
          <div>
            <p class="eyebrow">UNIFIED JOB SEARCH</p>
            <h2>Search and filter every connected source</h2>
            <p class="muted">Search results from enabled supported sources are combined into one list. Filters and sorting apply consistently across providers. Best-match ranking prioritizes title phrases, then title terms, employer names, and description matches.</p>
          </div>
        </div>
        <form method="GET" action="/" class="preferences-form">
          <div class="form-grid">
            <label for="search-query">Search keywords or role
              <input id="search-query" name="q" bind:value={filterQuery} maxlength="120" placeholder="Customer service, IT support, warehouse…" />
            </label>
            <label for="search-location">Search area
              <input id="search-location" name="location" bind:value={filterLocation} maxlength="100" placeholder={data.preferences?.locationLabel ?? 'City, state or ZIP'} />
            </label>
            <label for="search-type">Employment type
              <select id="search-type" name="type" bind:value={filterEmploymentType}>
                <option value="">All types</option>
                <option value="fulltime">Full-time</option>
                <option value="parttime">Part-time</option>
                <option value="internship">Internship</option>
                <option value="contract">Contract</option>
                <option value="temporary">Temporary</option>
              </select>
            </label>
            <label for="search-work">Work arrangement
              <select id="search-work" name="work" bind:value={filterWorkArrangement}>
                <option value="">All arrangements</option>
                <option value="onsite">On-site</option>
                <option value="hybrid">Hybrid</option>
                <option value="remote">Remote</option>
              </select>
            </label>
            <label for="search-source">Source
              <select id="search-source" name="source" bind:value={filterSourceId}>
                <option value="">All sources</option>
                {#each data.searchSources as source}
                  <option value={source.id}>{source.displayName}{source.enabled ? '' : ' (disabled)'}</option>
                {/each}
              </select>
            </label>
            <label for="search-posted">Posted within
              <select id="search-posted" name="posted" bind:value={filterPostedDays}>
                <option value="">Any time</option>
                <option value="7">7 days</option>
                <option value="14">14 days</option>
                <option value="30">30 days</option>
                <option value="90">90 days</option>
              </select>
            </label>
            <label for="search-sort">Sort by
              <select id="search-sort" name="sort" bind:value={filterSort}>
                <option value="relevance">Best match</option>
                <option value="newest">Newest postings</option>
                <option value="oldest">Oldest postings</option>
                <option value="company">Company name</option>
                <option value="recently_seen">Recently retrieved</option>
              </select>
            </label>
            <label for="search-min-score">Minimum match score
              <select id="search-min-score" name="score" bind:value={filterMinScore}>
                <option value="0">Any match</option><option value="40">40+ match</option><option value="60">60+ match</option><option value="75">75+ match</option><option value="90">90+ match</option>
              </select>
            </label>
            <label for="search-description">Description quality
              <select id="search-description" name="description" bind:value={filterDescription}>
                <option value="">Include listings without descriptions</option><option value="1">Description required</option>
              </select>
            </label>
            <label for="search-page-size">Results per page
              <select id="search-page-size" name="pageSize" bind:value={filterPageSize}>
                <option value="10">10</option>
                <option value="20">20</option>
                <option value="50">50</option>
              </select>
            </label>
          </div>
          <input type="hidden" name="page" value="1" />
          <div class="job-actions">
            <button class="primary" type="submit">Apply filters</button>
            <a class="text-link" href="/">Clear filters</a>
          </div>
        </form>
        <div class="job-actions">
          <button class="secondary" type="button" onclick={runSearch} disabled={working}>{working ? 'Searching sources…' : 'Search enabled sources'}</button>
        </div>
        <details class="advanced-search-options"><summary>Saved filter presets</summary>
        <div class="form-grid">
          <label>Save current filters as a preset
            <input bind:value={presetName} maxlength="80" placeholder="Entry-level remote support" />
          </label>
          <div class="job-actions">
            <button class="secondary" type="button" onclick={saveSearchPreset} disabled={!presetName.trim()}>Save preset</button>
          </div>
          {#if data.presets.length}
            <label>Load a saved preset
              <select bind:value={selectedPresetId}>
                {#each data.presets as preset}<option value={preset.id}>{preset.name}</option>{/each}
              </select>
            </label>
            <div class="job-actions"><button class="secondary" type="button" onclick={loadSearchPreset} disabled={!selectedPresetId}>Load preset</button></div>
          {/if}
        </div>
        {#if presetNotice}<p class="fine-print" role="status">{presetNotice}</p>{/if}
        </details>

      </section>
      <section class="panel">
        <div class="section-heading"><div><p class="eyebrow">SEARCH THE WIDER MARKET</p><h2>External job boards</h2><p class="muted">Use the same search terms and location on Indeed, LinkedIn, or ZipRecruiter. These searches open the provider directly; their listings are not scraped into Maxer.</p></div></div>
        <div class="job-actions">
          <a href={externalJobSearch('indeed')} target="_blank" rel="noopener noreferrer">Search Indeed</a>
          <a href={externalJobSearch('linkedin')} target="_blank" rel="noopener noreferrer">Search LinkedIn</a>
          <a href={externalJobSearch('ziprecruiter')} target="_blank" rel="noopener noreferrer">Search ZipRecruiter</a>
        </div>
      </section>
      {#if data.suggestions.searches.length || data.suggestions.jobs.length}
        <section class="panel">
          <div class="section-heading"><div><p class="eyebrow">PERSONALIZED DISCOVERY</p><h2>Suggested searches and jobs</h2><p class="muted">Suggestions adapt to your recent searches and the roles you save or apply to. They do not change your filters automatically.</p></div></div>
          {#if data.suggestions.searches.length}
            <h3>Searches to revisit</h3>
            <div class="job-actions">
              {#each data.suggestions.searches as suggestion}
                <a class="secondary" href={suggestionHref(suggestion.query)}>{suggestion.query} · {suggestion.searches} search(es)</a>
              {/each}
            </div>
            <ul class="preparation-list">
              {#each data.suggestions.searches as suggestion}
                <li>{suggestion.reason}</li>
              {/each}
            </ul>
          {/if}
          {#if data.suggestions.jobs.length}
            <h3>Roles similar to your interests</h3>
            <div class="job-list">
              {#each data.suggestions.jobs as suggestion (suggestion.job.id)}
                <article class="job-card">
                  <h3>{suggestion.job.title}</h3>
                  <p>{suggestion.job.employerName} · {suggestion.job.locationText ?? 'Location not disclosed'} · {suggestion.job.score ?? 0}/100 match</p>
                  <p class="fine-print">{suggestion.reason}</p>
                  <div class="job-actions">
                    {#if suggestion.job.applyUrl}<a href={suggestion.job.applyUrl} target="_blank" rel="noopener noreferrer">Open application</a>{:else if suggestion.job.sourceUrl}<a href={suggestion.job.sourceUrl} target="_blank" rel="noopener noreferrer">View posting</a>{/if}
                    <button class="quiet-button" type="button" onclick={() => setDisposition(suggestion.job.id, 'saved')}>Save job</button>
                  </div>
                </article>
              {/each}
            </div>
          {/if}
        </section>
      {/if}
      <section class="metrics">
        <article><span>Configured sources</span><strong>{data.searchSources.length}</strong></article>
        <article><span>Postings retrieved</span><strong>{data.matchSummary.totalPostings.toLocaleString()}</strong></article>
        <article><span>Eligible matches</span><strong>{data.matchSummary.matchedPostings.toLocaleString()}</strong></article>
        <article><span>Tracked applications</span><strong>{data.applications.length}</strong></article>
      </section>
      <section class="section">
        <div class="section-heading"><div><p class="eyebrow">MATCHED OPENINGS</p><h2>Search results</h2><p class="muted">{data.searchResults.total.toLocaleString()} matching jobs</p></div><a href="/applications">View applications</a></div>
        {#if data.jobs.length === 0}
          <div class="empty-state">
            {#if data.matchSummary.totalPostings === 0}
              <h3>No jobs have been retrieved yet</h3>
              <p>Search enabled sources to collect postings, or configure employer boards and public feeds.</p>
              <a class="text-link" href="/sources">Configure job sources</a>
            {:else}
              <h3>No jobs match these filters</h3>
              <p>Broaden your keywords or location, or remove one or more filters. Existing postings remain saved in Maxer.</p>
              <a class="text-link" href="/">Clear search filters</a>
            {/if}
          </div>
        {:else}
          <div class="job-list">
            {#each data.jobs as job (job.id)}
              {@const reasons = matchReasons(job.reasonsJson)}
              {@const factors = matchFactors(job.breakdownJson)}
              <article class="job-card job-result-card">
                <div class="job-main">
                  <div class="job-card-heading">
                    <div>
                      <h3>{job.title}</h3>
                      <p>{job.employerName} · {job.locationText ?? 'Location not disclosed'}</p>
                    </div>
                    <span class="score">{job.score ?? 0}<small>/100 match</small></span>
                  </div>
                  <div class="job-meta">
                    <span>{job.employmentType ?? 'Employment type unknown'}</span>
                    <span>{job.workArrangement ?? 'Work arrangement unknown'}</span>
                    <span class={'job-status status-' + job.status}>{job.status}</span>
                    {#if job.distanceMiles !== null}<span>~{Math.round(job.distanceMiles)} mi straight-line</span>{/if}
                    {#if formatHourlyPay(job)}<span>{formatHourlyPay(job)}</span>{/if}
                    {#if data.searchFilters.query && job.searchRelevance > 0}<span>Keyword rank {job.searchRelevance}</span>{/if}
                  </div>
                  {#if job.descriptionText}
                    <p class="description description-preview">{job.descriptionText.slice(0, 280)}{job.descriptionText.length > 280 ? '…' : ''}</p>
                    <details class="job-details">
                      <summary>Read complete job description</summary>
                      <div class="job-description-full">
                        {#each descriptionSections(job.descriptionText) as section}
                          <section class="description-section">
                            <h4>{section.heading}</h4>
                            {#each section.paragraphs as paragraph}<p>{paragraph}</p>{/each}
                            {#if section.bullets.length}<ul>{#each section.bullets as bullet}<li>{bullet}</li>{/each}</ul>{/if}
                          </section>
                        {/each}
                      </div>
                    </details>
                  {:else}
                    <p class="description description-missing">The source did not provide a job description.</p>
                  {/if}
                  <div class="job-freshness">
                    {#if job.postedAt}<span>Posted {formatDateTime(job.postedAt)}</span>{/if}
                    <span>Last seen in Maxer {freshnessLabel(job.lastSeenAt)} · {formatDateTime(job.lastSeenAt)}</span>
                    <span>First seen {formatDateTime(job.firstSeenAt)}</span>
                  </div>
                  {#if job.sourceDetails.length}
                    <div class="job-source-attribution">
                      <strong>Source attribution</strong>
                      {#each job.sourceDetails as source}
                        <div class="job-source-detail">
                          <strong>{source.name}</strong>
                          {#if source.url}<a href={source.url} target="_blank" rel="noopener noreferrer">Original listing</a>{/if}
                          <small>Retrieved {freshnessLabel(source.retrievedAt)} · {formatDateTime(source.retrievedAt)}</small>
                        </div>
                      {/each}
                    </div>
                  {/if}
                  <details class="match-details">
                    <summary>Why this match · {job.score ?? 0}/100</summary>
                    {#if reasons.length}
                      <ul class="match-reasons">
                        {#each reasons as reason}
                          <li>{reason}</li>
                        {/each}
                      </ul>
                    {:else}
                      <p class="fine-print">No specific positive match signals were recorded for this listing.</p>
                    {/if}
                    {#if factors.length}
                      <div class="match-factors">
                        {#each factors as factor}
                          <div><span>{factor.label}</span><strong>{factor.score}/{factor.max}</strong></div>
                        {/each}
                      </div>
                    {/if}
                    <p class="fine-print">The score is a ranking aid based on your saved preferences and confirmed resume skills. Verify requirements and details with the employer.</p>
                  </details>
                </div>
                <div class="job-actions job-result-actions">
                  {#if job.sourceUrl}<a href={job.sourceUrl} target="_blank" rel="noopener noreferrer">Open posting</a>{/if}
                  {#if job.applyUrl && job.applyUrl !== job.sourceUrl}<a href={job.applyUrl} target="_blank" rel="noopener noreferrer">Apply with employer</a>{/if}
                  <a class="text-link" href={'/tailor/' + job.id}>Tailor resume</a>
                  <a class="text-link" href={'/cover-letters/' + job.id}>Cover letter</a>
                  <button class="secondary" onclick={() => setDisposition(job.id, 'saved')}>Save</button>
                  <button class="quiet-button" onclick={() => trackApplication(job.id)}>Track</button>
                  <button class="quiet-button" onclick={() => setDisposition(job.id, 'hidden')}>Dismiss</button>
                </div>
              </article>
            {/each}
          </div>
        {/if}
        {#if data.searchResults.total > 0}
          <nav class="pagination-bar" aria-label="Job result pages">
            <p class="fine-print">Showing {(data.searchResults.page - 1) * data.searchResults.pageSize + 1}–{Math.min(data.searchResults.page * data.searchResults.pageSize, data.searchResults.total)} of {data.searchResults.total.toLocaleString()} jobs</p>
            <div class="pagination-controls">
              <a class="secondary" aria-label="Previous page" aria-disabled={data.searchResults.page <= 1} href={paginationHref(Math.max(1, data.searchResults.page - 1))}>Previous</a>
              {#each paginationPages() as pageNumber}
                {#if pageNumber === 1 && data.searchResults.page > 3}<span class="pagination-gap">…</span>{/if}
                <a class:current={pageNumber === data.searchResults.page} aria-current={pageNumber === data.searchResults.page ? 'page' : undefined} href={paginationHref(pageNumber)}>{pageNumber}</a>
                {#if pageNumber === data.searchResults.pageCount && data.searchResults.page < data.searchResults.pageCount - 2}<span class="pagination-gap">…</span>{/if}
              {/each}
              <a class="secondary" aria-label="Next page" aria-disabled={data.searchResults.page >= data.searchResults.pageCount} href={paginationHref(Math.min(data.searchResults.pageCount, data.searchResults.page + 1))}>Next</a>
            </div>
          </nav>
        {/if}
      </section>
      {#if data.hiddenJobs.length > 0}
        <section class="section">
          <div class="section-heading">
            <div><p class="eyebrow">RECOVERABLE LISTINGS</p><h2>Dismissed jobs</h2></div>
          </div>
          <div class="job-list">
            {#each data.hiddenJobs as job (job.id)}
              <article class="job-card">
                <div class="job-main">
                  <h3>{job.title}</h3>
                  <p>{job.employerName} · {job.locationText ?? 'Location not disclosed'}</p>
                  {#if job.distanceMiles !== null}<p class="fine-print">~{Math.round(job.distanceMiles)} mi straight-line</p>{/if}
                  {#if formatHourlyPay(job)}<p class="fine-print">{formatHourlyPay(job)}</p>{/if}
                  <p class="fine-print">Last seen {new Date(job.lastSeenAt).toLocaleString()}</p>
                </div>
                <div class="job-actions">
                  {#if job.sourceUrl}<a href={job.sourceUrl} target="_blank" rel="noopener noreferrer">Open posting</a>{/if}
                  <button class="secondary" onclick={() => setDisposition(job.id, 'seen')}>Restore job</button>
                </div>
              </article>
            {/each}
          </div>
        </section>
      {/if}
      <div class="two-column">
        <section class="panel">
          <div class="section-heading"><div><p class="eyebrow">CONNECTORS</p><h2>Connected job feeds</h2></div><a href="/sources">Manage</a></div>
          {#if data.sources.length}
            {#each data.sources as source}
              <div class="source-row"><div><strong>{source.displayName}</strong><small>{source.kind} · {source.identifier}</small></div><span class="status-dot status-on">{source.enabled ? 'Enabled' : 'Disabled'}</span></div>
            {/each}
          {:else}<p class="muted">No employer boards configured.</p>{/if}
          <form class="compact-form" onsubmit={addSource}>
            <label for="source-kind">Source type</label><select id="source-kind" bind:value={sourceKind}><option value="greenhouse">Greenhouse</option><option value="lever">Lever</option></select>
            <label for="source-name">Employer name</label><input id="source-name" bind:value={sourceName} maxlength="100" required placeholder="Employer" />
            <label for="source-id">Board identifier</label><input id="source-id" bind:value={sourceIdentifier} maxlength="80" required placeholder="employer-board-id" />
            <button class="secondary" disabled={working}>Add employer board</button>
          </form>
        </section>
        <section class="panel">
          <div class="section-heading"><div><p class="eyebrow">MANUAL CAPTURE</p><h2>Save a job</h2></div></div>
          <form class="compact-form" onsubmit={addManualJob}>
            <label for="manual-title">Job title</label><input id="manual-title" bind:value={manualTitle} required maxlength="250" />
            <label for="manual-employer">Employer</label><input id="manual-employer" bind:value={manualEmployer} required maxlength="200" />
            <label for="manual-location">Location</label><input id="manual-location" bind:value={manualLocation} maxlength="250" />
            <label for="manual-url">Posting URL (HTTPS)</label><input id="manual-url" type="url" bind:value={manualUrl} required placeholder="https://" />
            <button class="secondary" disabled={working}>Save job</button>
          </form>
        </section>
      </div>
    </main>
    <footer class="footer">Maxer · Local-first job discovery · Phase 1 foundation</footer>
  </div>
{/if}
