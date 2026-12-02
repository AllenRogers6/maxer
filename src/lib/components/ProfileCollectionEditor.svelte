<script lang="ts">
  import {
    moveProfileCollectionEntry,
    parseProfileCollection,
    profileCollectionConfig,
    serializeProfileCollection,
    updateProfileCollectionEntry,
    validateProfileCollection,
    type ProfileCollectionEntry,
    type ProfileCollectionKind
  } from '#lib/profile-records.js';

  export let kind: ProfileCollectionKind;
  export let value = '';
  export let disabled = false;
  export let valid = true;

  let entries = parseProfileCollection(value, kind);
  let lastSyncedValue = value;
  let nextId = entries.length;
  let rawMode = false;
  let characterCount = 0;

  $: config = profileCollectionConfig(kind);
  $: characterCount = rawMode ? value.length : serializeProfileCollection(entries, kind).length;
  $: valid = rawMode
    ? characterCount <= config.limit
    : characterCount <= config.limit && validateProfileCollection(entries, kind);

  $: if (value !== lastSyncedValue) {
    entries = parseProfileCollection(value, kind);
    nextId = Math.max(nextId, entries.length);
    lastSyncedValue = value;
  }

  function commit(next: ProfileCollectionEntry[]) {
    entries = next;
    const serialized = serializeProfileCollection(next, kind);
    lastSyncedValue = serialized;
    value = serialized;
  }

  function update(index: number, patch: Partial<Omit<ProfileCollectionEntry, 'id'>>) {
    commit(updateProfileCollectionEntry(entries, index, patch));
  }

  function addEntry() {
    commit([...entries, {
      id: kind + '-new-' + nextId++,
      title: '',
      subtitle: '',
      date: '',
      url: '',
      details: ''
    }]);
  }

  function removeEntry(index: number) {
    commit(entries.filter((_, currentIndex) => currentIndex !== index));
  }

  function moveEntry(index: number, offset: -1 | 1) {
    commit(moveProfileCollectionEntry(entries, index, offset));
  }

  function toggleRawMode() {
    if (rawMode) {
      entries = parseProfileCollection(value, kind);
      lastSyncedValue = value;
    }
    rawMode = !rawMode;
  }

  const sectionLabels = {
    projects: { section: 'Projects and selected work', item: 'Project', help: 'Capture what you built, your role, the tools you actually used, and the outcome you can explain.' },
    volunteer: { section: 'Volunteer experience', item: 'Volunteer role', help: 'Keep the role and organization together. Include dates and responsibilities when known.' },
    awards: { section: 'Awards and honors', item: 'Award', help: 'Record the exact recognition, who issued it, and when you received it.' }
  } satisfies Record<ProfileCollectionKind, { section: string; item: string; help: string }>;

  $: labels = sectionLabels[kind];
</script>

<section class="collection-editor" aria-label={labels.section}>
  <div class="editor-heading">
    <p>{labels.help}</p>
    <span class:invalid={!valid} aria-live="polite">{characterCount.toLocaleString()} / {config.limit.toLocaleString()} characters</span>
  </div>
  {#if !valid}
    <p class="editor-error" role="alert">
      {rawMode ? 'This section exceeds its character limit.' : 'Complete the title for each entry, use a valid HTTP or HTTPS link, or switch to the full-text editor to preserve the original format.'}
    </p>
  {/if}

  <button class="mode-toggle" type="button" disabled={disabled} on:click={toggleRawMode}>
    {rawMode ? 'Use structured entries' : 'Edit full text instead'}
  </button>

  {#if rawMode}
    <label for={'profile-collection-raw-' + kind}>Full {labels.section.toLowerCase()} text</label>
    <textarea id={'profile-collection-raw-' + kind} bind:value rows="8" maxlength={config.limit} disabled={disabled}></textarea>
  {:else}
    {#if entries.length === 0}
      <p class="empty-state">No {labels.section.toLowerCase()} added yet.</p>
    {/if}
    {#each entries as entry, index (entry.id)}
      <fieldset class="entry-card" disabled={disabled}>
        <legend>{labels.item} {index + 1}</legend>
        <label for={'profile-collection-title-' + kind + '-' + entry.id}>{kind === 'projects' ? 'Project name' : kind === 'volunteer' ? 'Role or activity' : 'Award or recognition'}</label>
        <input
          id={'profile-collection-title-' + kind + '-' + entry.id}
          value={entry.title}
          maxlength="240"
          placeholder={kind === 'projects' ? 'Example: Personal portfolio website' : kind === 'volunteer' ? 'Example: Food shelf volunteer' : 'Example: Academic honors'}
          on:input={(event) => update(index, { title: event.currentTarget.value })}
        />
        <div class="entry-grid">
          <label for={'profile-collection-subtitle-' + kind + '-' + entry.id}>{config.subtitle}
            <input
              id={'profile-collection-subtitle-' + kind + '-' + entry.id}
              value={entry.subtitle}
              maxlength="240"
              placeholder={kind === 'projects' ? 'Your contribution or context' : kind === 'volunteer' ? 'Organization or group' : 'School, organization, or issuer'}
              on:input={(event) => update(index, { subtitle: event.currentTarget.value })}
            />
          </label>
          <label for={'profile-collection-date-' + kind + '-' + entry.id}>Date or date range
            <input
              id={'profile-collection-date-' + kind + '-' + entry.id}
              value={entry.date}
              maxlength="80"
              placeholder="2024 or Jan 2023 – Dec 2024"
              on:input={(event) => update(index, { date: event.currentTarget.value })}
            />
          </label>
        </div>
        {#if kind === 'projects'}
          <label for={'profile-collection-url-' + kind + '-' + entry.id}>Project link (optional)
            <input
              id={'profile-collection-url-' + kind + '-' + entry.id}
              type="url"
              value={entry.url}
              maxlength="2048"
              placeholder="https://…"
              on:input={(event) => update(index, { url: event.currentTarget.value })}
            />
          </label>
        {/if}
        <label for={'profile-collection-details-' + kind + '-' + entry.id}>Description and contributions
          <textarea
            id={'profile-collection-details-' + kind + '-' + entry.id}
            value={entry.details}
            rows="3"
            maxlength={config.limit}
            placeholder="Describe what you did, the tools or methods used, and any outcome you can verify."
            on:input={(event) => update(index, { details: event.currentTarget.value })}
          ></textarea>
        </label>
        <div class="entry-actions">
          <button type="button" disabled={disabled || index === 0} on:click={() => moveEntry(index, -1)}>Move up</button>
          <button type="button" disabled={disabled || index === entries.length - 1} on:click={() => moveEntry(index, 1)}>Move down</button>
          <button type="button" class="remove" disabled={disabled} on:click={() => removeEntry(index)}>Remove</button>
        </div>
      </fieldset>
    {/each}
    <button class="add-entry" type="button" disabled={disabled} on:click={addEntry}>Add {labels.item.toLowerCase()}</button>
  {/if}
</section>

<style>
  .collection-editor { display: grid; gap: 11px; min-width: 0; }
  .editor-heading { display: flex; flex-wrap: wrap; align-items: start; justify-content: space-between; gap: 6px 12px; }
  .editor-heading p { max-width: 66ch; margin: 0; color: var(--mx-muted); font-size: 12px; }
  .editor-heading span { color: var(--mx-muted); font-size: 10px; font-variant-numeric: tabular-nums; }
  .editor-heading span.invalid, .editor-error { color: var(--mx-danger); }
  .editor-error { margin: 0; font-size: 11px; }
  .mode-toggle { justify-self: start; min-height: 36px; padding: 4px 0; border: 0; background: transparent; color: var(--mx-accent-strong); font-size: 11px; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
  .entry-card { display: grid; min-width: 0; gap: 10px; margin: 0; padding: 14px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface); }
  .entry-card legend { padding-inline: 5px; color: var(--mx-text); font-size: 12px; font-weight: 750; }
  .entry-card label, .collection-editor > label { display: grid; gap: 5px; margin: 0; color: var(--mx-text); font-size: 11px; font-weight: 680; }
  .entry-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .entry-card textarea, .collection-editor textarea { min-height: 84px; resize: vertical; }
  .entry-actions { display: flex; flex-wrap: wrap; gap: 7px; }
  .entry-actions button, .add-entry { min-height: 38px; padding: 7px 11px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-control); background: var(--mx-surface-muted); color: var(--mx-text); font-size: 11px; font-weight: 700; }
  .entry-actions .remove { margin-left: auto; border-color: color-mix(in srgb, var(--mx-danger) 35%, var(--mx-border)); background: var(--mx-danger-soft); color: var(--mx-danger); }
  .add-entry { justify-self: start; border-color: var(--mx-accent); background: var(--mx-accent-soft); color: var(--mx-accent-strong); }
  .empty-state { margin: 0; padding: 12px; border: 1px dashed var(--mx-border); border-radius: var(--mx-radius-control); color: var(--mx-muted); font-size: 12px; }
  @media (max-width: 620px) {
    .entry-grid { grid-template-columns: 1fr; }
    .entry-actions .remove { margin-left: 0; }
  }
</style>
