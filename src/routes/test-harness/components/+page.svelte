<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import Select from '#lib/components/ui/Select.svelte';

  let dialogOpen = false;
  let workArrangement = 'remote';
  let submitted = false;

  const arrangements = [
    { value: 'remote', label: 'Remote' },
    { value: 'hybrid', label: 'Hybrid' },
    { value: 'onsite', label: 'On-site' }
  ];

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    submitted = true;
  }
</script>

<svelte:head>
  <title>Isolated component harness</title>
  <meta name="description" content="Isolated component and accessibility regression harness." />
</svelte:head>

<main class="content component-harness" data-testid="component-harness">
  <h1>Component behavior harness</h1>
  <p class="muted">Isolated controls for keyboard, theme, responsive, and accessibility checks.</p>

  <div class="component-harness-grid">
    <section class="panel" aria-labelledby="component-test-disclosure-heading">
      <h2 id="component-test-disclosure-heading">Disclosure behavior</h2>
      <DisclosureSection
        id="component-test-disclosure"
        title="Advanced test settings"
        summary="Controls used by isolated component regression tests."
        tier="advanced"
        description="This content is only rendered by the test harness."
      >
        <p data-testid="disclosure-content">The disclosure content is available.</p>
        <label>
          Test input
          <input aria-label="Component test input" value="ready" />
        </label>
      </DisclosureSection>
    </section>

    <section class="panel" aria-labelledby="component-test-form-heading">
      <h2 id="component-test-form-heading">Form controls</h2>
      <form class="component-test-form" onsubmit={handleSubmit}>
        <label id="component-test-name-label" for="component-test-name">Display name</label>
        <input id="component-test-name" name="displayName" aria-labelledby="component-test-name-label" autocomplete="name" required />
        <label id="component-test-notes-label" for="component-test-notes">Notes</label>
        <textarea id="component-test-notes" name="notes" aria-labelledby="component-test-notes-label" rows="3"></textarea>
        <button type="submit">Save test settings</button>
        <p class="muted" role="status" aria-live="polite" data-testid="form-submit-status">
          {submitted ? 'Test settings saved.' : 'Changes have not been saved.'}
        </p>
      </form>
    </section>

    <section class="panel" aria-labelledby="component-test-dialog-heading">
      <h2 id="component-test-dialog-heading">Dialog and select</h2>
      <p class="muted">Opens a labelled native dialog containing the shared select control.</p>
      <button type="button" onclick={() => (dialogOpen = true)}>Open settings dialog</button>
      <Dialog
        bind:open={dialogOpen}
        title="Component settings"
        description="Choose a work arrangement for the accessibility test."
      >
        <Select
          id="component-test-arrangement"
          label="Work arrangement"
          bind:value={workArrangement}
          options={arrangements}
        />
        <p class="muted" data-testid="selected-arrangement">Selected: {workArrangement}</p>
        {#snippet footer()}
          <div class="component-test-dialog-actions">
            <button type="button" onclick={() => (dialogOpen = false)}>Apply settings</button>
          </div>
        {/snippet}
      </Dialog>
    </section>

    <section class="panel" aria-labelledby="component-test-table-heading">
      <h2 id="component-test-table-heading">Responsive data table</h2>
      <div class="table-scroll">
        <table aria-label="Example job queue">
          <caption>Example job queue</caption>
          <thead>
            <tr>
              <th scope="col">Position</th>
              <th scope="col">Employer</th>
              <th scope="col">Status</th>
              <th scope="col">Updated</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Support specialist</th>
              <td>Northstar Systems</td>
              <td>Saved</td>
              <td>Today</td>
            </tr>
            <tr>
              <th scope="row">Operations coordinator</th>
              <td>Lakeview Group</td>
              <td>Reviewing</td>
              <td>Yesterday</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</main>

<style>
  .component-harness { display:grid; gap:18px; }
  .component-harness-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); align-items:start; gap:16px; }
  .component-harness-grid > .panel { display:grid; align-content:start; gap:12px; min-width:0; }
  .component-harness-grid h2 { margin:0; font-size:16px; }
  .component-test-form { display:grid; gap:10px; }
  .component-test-form p { margin:0; }
  .component-test-dialog-actions { display:flex; justify-content:flex-end; padding:0 var(--mx-space-6) var(--mx-space-5); }
  .table-scroll { width:100%; max-width:100%; overflow-x:auto; }
  .component-harness table { width:100%; min-width:520px; border-collapse:collapse; text-align:left; }
  .component-harness caption { padding:0 0 8px; color:var(--mx-muted); text-align:left; font-size:12px; }
  .component-harness th,.component-harness td { padding:10px; border-bottom:1px solid var(--mx-border); font-size:12px; }
  .component-harness th { color:var(--mx-text); font-weight:700; }
  .component-harness td { color:var(--mx-muted); }
  @media (max-width:700px) {
    .component-harness-grid { grid-template-columns:minmax(0,1fr); }
    .component-test-dialog-actions { padding:0 var(--mx-space-4) var(--mx-space-4); }
  }
</style>
