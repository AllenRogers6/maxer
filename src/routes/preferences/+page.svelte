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
  let notice = '';
  let errorMessage = '';
  let saving = false;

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
          minimumPayCents: minimum === null ? null : Math.round(minimum * 100)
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
</script>

<svelte:head><title>Preferences · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/">← Dashboard</a>
  <p class="eyebrow">SEARCH CONFIGURATION</p>
  <h1>Search preferences</h1>
  <p class="muted">These settings affect future searches and recalculate scores for saved postings. They do not change source coverage.</p>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  <form class="preferences-form" onsubmit={save}>
    <section class="panel">
      <h2>Location</h2>
      <div class="form-grid">
        <label>Search area
          <input bind:value={locationLabel} maxlength="120" required placeholder="Minneapolis–Saint Paul, MN" />
        </label>
        <label>ZIP code (optional)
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
      <p class="muted">Minimum pay is stored as a preference. Pay parsing and pay-based filtering are not yet implemented.</p>
      <label>Minimum compensation amount
        <span class="input-suffix"><span>$</span><input bind:value={minimumPay} type="number" min="0" step="0.01" placeholder="No minimum" /></span>
      </label>
    </section>
    <button class="primary" type="submit" disabled={saving || employmentTypes.length === 0}>{saving ? 'Saving…' : 'Save preferences'}</button>
  </form>
</main>
