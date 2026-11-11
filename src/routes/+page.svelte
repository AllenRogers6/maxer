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

  function externalJobSearch(provider: 'indeed' | 'linkedin' | 'ziprecruiter'): string {
    const preferences = data.preferences;
    const query = preferences?.searchQuery || preferences?.targetTitles.join(' OR ') || '';
    const location = preferences?.locationLabel || '';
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
    notice = 'Searching enabled job feeds…';
    working = true;
    try {
      const response = await fetch('/api/searches', { method: 'POST' });
      const result = await response.json() as { sourceCount: number; resultCount: number; errorCount: number; status: string };
      if (!response.ok) throw new Error('error' in result ? String(result.error) : 'Search failed.');
      const enabledSources = data.sources.filter((source) => source.enabled).length;
      if (enabledSources === 0) {
        notice = data.sources.length === 0 ? 'No job feeds are enabled yet. Configure a feed or add a supported employer board.' : 'All job feeds are disabled. Enable a source before searching.';
      } else {
        notice = result.errorCount > 0
          ? 'Search completed with ' + result.errorCount + ' source errors. ' + result.resultCount + ' postings were retrieved.'
          : 'Search completed. ' + result.resultCount + ' postings were retrieved across ' + result.sourceCount + ' sources.';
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
    <header class="topbar">
      <a class="brand" href="/"><span class="brand-mark small">M</span> Maxer</a>
      <nav aria-label="Main navigation"><a class="active" href="/">Find jobs</a><a href="/sources">Sources</a><a href="/applications">Applications</a><a href="/resumes">Resumes</a><a href="/preferences">Preferences</a></nav>
      <button class="quiet-button" onclick={logout}>Lock</button>
    </header>
    <main class="content">
      <section class="page-heading">
        <div><p class="eyebrow">YOUR SEARCH WORKSPACE</p><h1>Find your next job.</h1><p class="muted">Relevant openings, ranked transparently. Your job data stays on this device.</p></div>
        <button class="primary" onclick={runSearch} disabled={working}>{working ? 'Searching…' : 'Run search'}</button>
      </section>
      {#if notice}<p class="notice" role="status">{notice}</p>{/if}
      <section class="panel">
        <div class="section-heading"><div><p class="eyebrow">SEARCH THE WIDER MARKET</p><h2>External job boards</h2><p class="muted">Use the same search terms and location on Indeed, LinkedIn, or ZipRecruiter. These searches open the provider directly; their listings are not scraped into Maxer.</p></div></div>
        <div class="job-actions">
          <a href={externalJobSearch('indeed')} target="_blank" rel="noopener noreferrer">Search Indeed</a>
          <a href={externalJobSearch('linkedin')} target="_blank" rel="noopener noreferrer">Search LinkedIn</a>
          <a href={externalJobSearch('ziprecruiter')} target="_blank" rel="noopener noreferrer">Search ZipRecruiter</a>
        </div>
      </section>
      <section class="metrics">
        <article><span>Configured sources</span><strong>{data.sources.length}</strong></article>
        <article><span>Postings retrieved</span><strong>{data.matchSummary.totalPostings.toLocaleString()}</strong></article>
        <article><span>Eligible matches</span><strong>{data.matchSummary.matchedPostings.toLocaleString()}</strong></article>
        <article><span>Tracked applications</span><strong>{data.applications.length}</strong></article>
      </section>
      <section class="section">
        <div class="section-heading"><div><p class="eyebrow">MATCHED OPENINGS</p><h2>Recent jobs</h2></div><a href="/applications">View applications</a></div>
        {#if data.jobs.length === 0}
          <div class="empty-state">
            {#if data.matchSummary.matchedPostings > 0}
              <h3>No visible jobs right now</h3>
              <p>{data.matchSummary.matchedPostings.toLocaleString()} postings passed your filters, but {data.matchSummary.dismissedPostings.toLocaleString()} are currently dismissed. Review the dismissed listings below to restore any you want to see.</p>
            {:else if data.matchSummary.totalPostings > 0}
              <h3>No postings match your current preferences</h3>
              <p>Maxer has retrieved {data.matchSummary.totalPostings.toLocaleString()} postings from your enabled job feeds. Retrieval is not the same as matching: {data.matchSummary.excludedPostings.toLocaleString()} were excluded by your filters{data.matchSummary.unscoredPostings ? ' and ' + data.matchSummary.unscoredPostings.toLocaleString() + ' have not been scored' : ''}.</p>
              {#if data.matchSummary.exclusionReasons.length > 0}
                <p>Most common exclusion reasons:</p>
                <ul>
                  {#each data.matchSummary.exclusionReasons as reason}
                    <li>{reason.reason}: {reason.count.toLocaleString()}</li>
                  {/each}
                </ul>
              {/if}
              <a class="text-link" href="/preferences">Review search preferences</a>
              <a class="text-link" href="/sources">Add employer boards with openings in your area</a>
            {:else}
              <h3>No jobs yet</h3>
              <p>Enable one of the connected job feeds, add employer boards for supported ATS providers, search external job boards, or save a job manually.</p>
              <a class="text-link" href="/sources">Configure job sources</a>
            {/if}
          </div>
        {:else}
          <div class="job-list">
            {#each data.jobs as job (job.id)}
              <article class="job-card">
                <div class="job-main">
                  <div class="job-card-heading"><div><h3>{job.title}</h3><p>{job.employerName} · {job.locationText ?? 'Location not disclosed'}</p>{#if job.sourceNames}<p class="fine-print">Source: {job.sourceNames}</p>{/if}</div><span class="score">{job.score ?? 0}<small>/100</small></span></div>
                  <div class="job-meta"><span>{job.employmentType ?? 'Employment type unknown'}</span><span>{job.workArrangement ?? 'Work arrangement unknown'}</span><span>{job.status}</span>{#if job.distanceMiles !== null}<span>~{Math.round(job.distanceMiles)} mi straight-line</span>{/if}{#if formatHourlyPay(job)}<span>{formatHourlyPay(job)}</span>{/if}</div>
                  {#if job.descriptionText}<p class="description">{job.descriptionText.slice(0, 260)}{job.descriptionText.length > 260 ? '…' : ''}</p>{/if}
                  <p class="fine-print">Last checked {new Date(job.lastSeenAt).toLocaleString()}</p>
                </div>
                <div class="job-actions">
                  {#if job.sourceUrl}<a href={job.sourceUrl} target="_blank" rel="noopener noreferrer">Open posting</a>{/if}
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
