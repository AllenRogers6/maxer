<script lang="ts">
  import type { PageData } from './$types.js';
  export let data: PageData;

  let locationLabel = data.preferences.locationLabel;
  let postalCode = data.preferences.postalCode ?? '';
  let radiusMiles = data.preferences.radiusMiles;
  let employmentTypes = [...data.preferences.employmentTypes];
  let includeRemote = data.preferences.includeRemote;
  let includeContract = data.preferences.includeContract;
  let minimumPay = data.preferences.minimumPayCents === null ? '' : String(data.preferences.minimumPayCents / 100);
  let searchQuery = data.preferences.searchQuery;
  let targetTitlesText = data.preferences.targetTitles.join('\n');
  let requiredKeywordsText = data.preferences.requiredKeywords.join('\n');
  let preferredKeywordsText = data.preferences.preferredKeywords.join('\n');
  let excludedKeywordsText = data.preferences.excludedKeywords.join('\n');
  let maxPostingAgeDays = data.preferences.maxPostingAgeDays;
  function splitTerms(value: string): string[] {
    return [...new Set(value.split(/[\r\n,;]+/).map((term) => term.trim()).filter(Boolean))].slice(0, 30);
  }
  let notice = '';
  let errorMessage = '';
  let saving = false;
  let scheduleEnabled = data.schedule.enabled;
  let intervalMinutes = data.schedule.intervalMinutes;
  let scheduleNotice = '';
  let scheduleError = '';
  let scheduleSaving = false;

  async function save(event: SubmitEvent) {
    event.preventDefault();
    notice = '';
    errorMessage = '';
    const minimum = minimumPay.trim() === '' ? null : Number(minimumPay);
    if (minimum !== null && (!Number.isFinite(minimum) || minimum < 0)) {
      errorMessage = 'Enter a valid minimum amount, or leave it blank.';
      return;
    }
    saving = true;
    try {
      const response = await fetch('/api/preferences', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          locationLabel,
          postalCode: postalCode.trim() === '' ? null : postalCode.trim(),
          radiusMiles,
          employmentTypes,
          includeRemote,
          includeContract,
          minimumPayCents: minimum === null ? null : Math.round(minimum * 100),
          searchQuery,
          targetTitles: splitTerms(targetTitlesText).slice(0, 10),
          requiredKeywords: splitTerms(requiredKeywordsText),
          preferredKeywords: splitTerms(preferredKeywordsText),
          excludedKeywords: splitTerms(excludedKeywordsText),
          maxPostingAgeDays
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Preferences could not be saved.');
      notice = 'Preferences saved. Existing matches were recalculated.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Preferences could not be saved.';
    } finally {
      saving = false;
    }
  }
  async function saveSchedule(event: SubmitEvent) {
    event.preventDefault();
    scheduleNotice = '';
    scheduleError = '';
    scheduleSaving = true;
    try {
      const response = await fetch('/api/schedule', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: scheduleEnabled, intervalMinutes })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Schedule could not be saved.');
      scheduleNotice = scheduleEnabled ? 'Scheduled searches enabled.' : 'Scheduled searches disabled.';
    } catch (error) {
      scheduleError = error instanceof Error ? error.message : 'Schedule could not be saved.';
    } finally {
      scheduleSaving = false;
    }
  }

  let accountNotice = '';
  let accountError = '';
  let deleting = false;
  let deletePassword = '';
  let deleteConfirmation = '';

  async function deleteWorkspace(event: SubmitEvent) {
    event.preventDefault();
    accountNotice = '';
    accountError = '';
    deleting = true;
    try {
      const response = await fetch('/api/data/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: deletePassword, confirmation: deleteConfirmation })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Workspace data could not be deleted.');
      if (result.storageCompacted) location.assign('/');
      else {
        accountNotice = 'Workspace records and sessions were deleted, but SQLite could not compact the database file. Stop other Maxer processes and retry cleanup before reusing this data directory.';
        deletePassword = '';
        deleteConfirmation = '';
      }
    } catch (error) {
      accountError = error instanceof Error ? error.message : 'Workspace data could not be deleted.';
    } finally {
      deleting = false;
    }
  }
</script>

<svelte:head><title>Preferences · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/">← Dashboard</a>
  <p class="eyebrow">SEARCH CONFIGURATION</p>
  <h1>Search preferences</h1>
  <p class="muted">These settings affect future searches and recalculate scores for saved postings. They do not change source coverage.</p>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  <section class="panel">
    <h2>Automatic search</h2>
      <p class="muted">The separate worker must be running for scheduled searches to execute.</p>
      <p class="fine-print">{data.schedule.workerActive ? 'Worker detected' : 'Worker not detected — start it with npm run worker.'}</p>
      {#if data.schedule.lastCompletedAt}<p class="fine-print">Last scheduled run: {new Date(data.schedule.lastCompletedAt).toLocaleString()}</p>{/if}
      {#if data.schedule.lastError}<p class="error">Last worker error: {data.schedule.lastError}</p>{/if}
      <form class="schedule-form" onsubmit={saveSchedule}>
        <label class="check-option"><input type="checkbox" bind:checked={scheduleEnabled} /> Enable scheduled searches</label>
        <label>Search interval
          <select bind:value={intervalMinutes}>
            <option value={60}>Every hour</option>
            <option value={360}>Every 6 hours</option>
            <option value={720}>Every 12 hours</option>
            <option value={1440}>Daily</option>
            <option value={10080}>Weekly</option>
          </select>
        </label>
        {#if data.schedule.nextRunAt}<p class="fine-print">Next run: {new Date(data.schedule.nextRunAt).toLocaleString()}</p>{/if}
        {#if scheduleNotice}<p class="notice" role="status">{scheduleNotice}</p>{/if}
        {#if scheduleError}<p class="error" role="alert">{scheduleError}</p>{/if}
        <button class="secondary" type="submit" disabled={scheduleSaving}>{scheduleSaving ? 'Saving…' : 'Save schedule'}</button>
    </form>
  </section>
  <form class="preferences-form" onsubmit={save}>
    <section class="panel">
      <h2>Search intent and relevance</h2>
      <p class="muted">Use these to discover roles and rank them against your confirmed resume. Target titles improve relevance; required and excluded terms are hard filters. No screening or eligibility answers are generated from these settings.</p>
      <label>General search terms
        <input bind:value={searchQuery} maxlength="120" placeholder="customer support, operations, entry-level" />
      </label>
      <label>Target job titles (one per line)
        <textarea bind:value={targetTitlesText} rows="3" placeholder="Customer Service Representative&#10;Operations Associate&#10;Administrative Assistant"></textarea>
      </label>
      <div class="form-grid">
        <label>Must-have keywords (every term must appear)
          <textarea bind:value={requiredKeywordsText} rows="3" placeholder="full-time&#10;customer service"></textarea>
        </label>
        <label>Preferred keywords (boost matching jobs)
          <textarea bind:value={preferredKeywordsText} rows="3" placeholder="training provided&#10;career growth"></textarea>
        </label>
        <label>Exclude keywords
          <textarea bind:value={excludedKeywordsText} rows="3" placeholder="commission only&#10;unpaid"></textarea>
        </label>
      </div>
      <label>Maximum posting age
        <select bind:value={maxPostingAgeDays}>
          <option value={null}>Any age</option>
          <option value={1}>Past 24 hours</option>
          <option value={3}>Past 3 days</option>
          <option value={7}>Past 7 days</option>
          <option value={14}>Past 14 days</option>
          <option value={30}>Past 30 days</option>
          <option value={90}>Past 90 days</option>
        </select>
      </label>
    </section>
    <section class="panel">
      <h2>Location</h2>
      <p class="muted">Enter a 5-digit ZIP to set the center for a metro-wide search. Supported Minnesota city names also resolve. Distances use offline Census area points and are approximate straight-line miles, not driving routes or street-level distances. Unknown locations remain eligible.</p>
      <div class="form-grid">
        <label>Search area
          <input bind:value={locationLabel} maxlength="120" required placeholder="Minneapolis–Saint Paul, MN" />
        </label>
        <label>ZIP code (recommended for radius filtering)
          <input bind:value={postalCode} inputmode="numeric" maxlength="5" pattern="[0-9]{5}" placeholder="55420" />
        </label>
        <label>Search radius
          <span class="input-suffix"><input type="number" bind:value={radiusMiles} min="1" max="150" required /><span>miles</span></span>
        </label>
      </div>
    </section>
    <section class="panel">
      <h2>Employment type</h2>
      <p class="muted">At least one type must be selected. Listings with unknown employment type remain eligible.</p>
      <div class="check-grid">
        <label class="check-option"><input type="checkbox" bind:group={employmentTypes} value="fulltime" /> Full-time</label>
        <label class="check-option"><input type="checkbox" bind:group={employmentTypes} value="parttime" /> Part-time</label>
        <label class="check-option"><input type="checkbox" bind:group={employmentTypes} value="internship" /> Internship</label>
        <label class="check-option"><input type="checkbox" bind:group={employmentTypes} value="contract" /> Contract</label>
        <label class="check-option"><input type="checkbox" bind:group={employmentTypes} value="temporary" /> Temporary / seasonal</label>
      </div>
      <label class="check-option"><input type="checkbox" bind:checked={includeContract} /> Include identified contract, temporary, and seasonal roles</label>
      <label class="check-option"><input type="checkbox" bind:checked={includeRemote} /> Include remote positions</label>
    </section>
    <section class="panel">
      <h2>Compensation</h2>
      <p class="muted">The minimum is compared with confirmed USD hourly ranges when a provider supplies them. Jobs with unknown or overlapping pay remain eligible.</p>
      <label>Minimum hourly pay (USD)
        <span class="input-suffix"><span>$</span><input bind:value={minimumPay} type="number" min="0" step="0.01" placeholder="No minimum" /></span>
      </label>
    </section>
    <button class="primary" type="submit" disabled={saving || employmentTypes.length === 0}>{saving ? 'Saving…' : 'Save preferences'}</button>
  </form>
  <section class="panel data-management">
    <h2>Export or delete data</h2>
    <p class="muted">Export your jobs, applications, notes, source settings, preferences, search history, and uploaded resume files as a JSON file. Resume contents are included in Base64; password hashes and session tokens are never included.</p>
    <a class="secondary export-link" href="/api/data/export">Download JSON export</a>
    <div class="deletion-warning">
      <h3>Permanent deletion</h3>
      <p>This removes your local owner account, preferences, employer boards, jobs, saved and hidden states, applications and notes, uploaded resumes, search history, and worker state. It cannot be undone. You will return to the initial setup screen.</p>
      <p class="fine-print">Database cleanup cannot erase operating-system backups or snapshots, and storage hardware may retain remapped copies. Keep full-disk encryption enabled on this device.</p>
    </div>
    {#if accountNotice}<p class="notice" role="status">{accountNotice}</p><a class="back-link" href="/">Return to setup</a>{/if}
    {#if accountError}<p class="error" role="alert">{accountError}</p>{/if}
    <form class="compact-form" onsubmit={deleteWorkspace}>
      <label for="delete-password">Current password</label>
      <input id="delete-password" type="password" bind:value={deletePassword} autocomplete="current-password" required maxlength="1024" />
      <label for="delete-confirmation">Type DELETE to confirm</label>
      <input id="delete-confirmation" bind:value={deleteConfirmation} autocomplete="off" required pattern="DELETE" />
      <button class="danger-button" type="submit" disabled={deleting || !deletePassword || deleteConfirmation !== 'DELETE'}>{deleting ? 'Deleting…' : 'Permanently delete all data'}</button>
    </form>
  </section>
</main>
