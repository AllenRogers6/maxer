<script lang="ts">
  import {
    moveProfileExperienceEntry,
    parseProfileExperience,
    serializeProfileExperience,
    updateProfileExperienceEntry,
    type ProfileExperienceEntry
  } from '#lib/profile-experience.js';

  export let value = '';
  export let disabled = false;
  export let valid = true;

  let entries: ProfileExperienceEntry[] = parseProfileExperience(value);
  let lastSyncedValue = value;
  let nextId = entries.length;
  let characterCount = 0;
  let rawMode = false;

  $: characterCount = rawMode ? value.length : serializeProfileExperience(entries).length;
  $: valid = characterCount <= 12000;

  $: if (value !== lastSyncedValue) {
    entries = parseProfileExperience(value);
    nextId = Math.max(nextId, entries.length);
    lastSyncedValue = value;
  }

  function commit(next: ProfileExperienceEntry[]) {
    entries = next;
    const serialized = serializeProfileExperience(next);
    lastSyncedValue = serialized;
    value = serialized;
  }

  function update(index: number, patch: Partial<ProfileExperienceEntry>) {
    commit(updateProfileExperienceEntry(entries, index, patch));
  }

  function updateDetails(index: number, text: string) {
    update(index, { details: text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) });
  }

  function addRole() {
    commit([...entries, {
      id: 'experience-new-' + nextId++,
      title: '',
      organization: '',
      startDate: '',
      endDate: '',
      current: false,
      details: []
    }]);
  }

  function removeRole(index: number) {
    commit(entries.filter((_, currentIndex) => currentIndex !== index));
  }

  function moveRole(index: number, offset: -1 | 1) {
    commit(moveProfileExperienceEntry(entries, index, offset));
  }
</script>

<section class="experience-editor" aria-label="Structured work history">
  <p class="editor-help">Add each position separately. Keep responsibilities and accomplishments tied to the role where they happened.</p>
  <p class:over-limit={!valid} class="character-count" aria-live="polite">{characterCount.toLocaleString()} / 12,000 characters</p>
  {#if !valid}
    <p class="editor-error" role="alert">Work history exceeds the 12,000-character limit. Shorten the entries before saving.</p>
  {/if}
  <button type="button" class="mode-toggle" disabled={disabled} on:click={() => rawMode = !rawMode}>
    {rawMode ? 'Edit individual positions' : 'Edit full work history text'}
  </button>
  {#if rawMode}
    <label for="profile-experience-raw">Full work history text</label>
    <textarea id="profile-experience-raw" bind:value={value} rows="12" spellcheck="true" disabled={disabled}></textarea>
  {:else}
    {#if entries.length === 0}
      <p class="empty">No work history has been added.</p>
    {/if}
    {#each entries as entry, index (entry.id)}
      <fieldset disabled={disabled}>
        <legend>Position {index + 1}</legend>
        <div class="fields">
          <label>
            Job title
            <input
              value={entry.title}
              maxlength="120"
              placeholder="Customer Support Associate"
              on:input={(event) => update(index, { title: event.currentTarget.value })}
            />
          </label>
          <label>
            Employer
            <input
              value={entry.organization}
              maxlength="120"
              placeholder="Company or organization"
              on:input={(event) => update(index, { organization: event.currentTarget.value })}
            />
          </label>
          <label>
            Start date
            <input
              value={entry.startDate}
              maxlength="40"
              placeholder="Jan 2023 or 2023"
              on:input={(event) => update(index, { startDate: event.currentTarget.value })}
            />
          </label>
          <label>
            End date
            <input
              value={entry.endDate}
              maxlength="40"
              placeholder="Dec 2024"
              disabled={entry.current}
              on:input={(event) => update(index, { endDate: event.currentTarget.value })}
            />
          </label>
        </div>
        <label class="current-option">
          <input
            type="checkbox"
            checked={entry.current}
            on:change={(event) => update(index, { current: event.currentTarget.checked, endDate: '' })}
          />
          I currently work here
        </label>
        <label>
          Responsibilities and accomplishments
          <textarea
            value={entry.details.join('\n')}
            rows="3"
            maxlength="3000"
            placeholder="Assisted customers and resolved questions&#10;Maintained accurate inventory records"
            on:input={(event) => updateDetails(index, event.currentTarget.value)}
          ></textarea>
        </label>
        <div class="actions">
          <button type="button" class="quiet-button" disabled={disabled || index === 0} on:click={() => moveRole(index, -1)}>Move up</button>
          <button type="button" class="quiet-button" disabled={disabled || index === entries.length - 1} on:click={() => moveRole(index, 1)}>Move down</button>
          <button type="button" class="remove" disabled={disabled} on:click={() => removeRole(index)}>Remove position</button>
        </div>
      </fieldset>
    {/each}
    <button type="button" class="add-role" disabled={disabled} on:click={addRole}>Add work experience</button>
  {/if}
</section>

<style>
  .experience-editor { display: grid; gap: 12px; }
  .editor-help, .empty { margin: 0; color: var(--mx-muted); font-size: 12px; }
  .character-count { margin: -7px 0 0; color: var(--mx-muted); font-size: 10px; text-align: right; }
  .character-count.over-limit, .editor-error { color: var(--mx-danger); }
  .editor-error { margin: 0; font-size: 11px; }
  .mode-toggle { justify-self: start; padding: 4px 0; border: 0; background: transparent; color: var(--mx-accent-strong); font-size: 11px; font-weight: 650; text-decoration: underline; text-underline-offset: 3px; }
  fieldset { min-width: 0; margin: 0; padding: 14px 0; border: 0; border-top: 1px solid var(--mx-border); }
  legend { padding: 0 8px 0 0; color: var(--mx-text); font-size: 13px; font-weight: 700; }
  .fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; }
  label { display: grid; gap: 6px; color: var(--mx-text); font-size: 12px; font-weight: 650; }
  .current-option { display: flex; width: fit-content; align-items: center; gap: 8px; margin: 10px 0; font-weight: 500; }
  .current-option input { margin: 0; }
  textarea { min-height: 80px; resize: vertical; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .actions button, .add-role { min-height: 36px; padding: 7px 11px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-control); background: var(--mx-surface); color: var(--mx-text); font-size: 11px; font-weight: 650; }
  .actions button:disabled { opacity: .5; }
  .actions .remove { margin-left: auto; color: var(--mx-danger); }
  .add-role { justify-self: start; border-color: var(--mx-accent); color: var(--mx-accent-strong); }
  @media (max-width: 600px) {
    .fields { grid-template-columns: 1fr; }
    .actions .remove { margin-left: 0; }
  }
</style>
