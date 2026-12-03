<script lang="ts">
  import {
    addProfileSkill,
    parseProfileSkills,
    serializeProfileSkills,
    updateProfileSkill
  } from '#lib/profile-skills.js';

  export let value = '';
  export let disabled = false;
  export let valid = true;

  let skills = parseProfileSkills(value);
  let lastSyncedValue = value;
  let newSkill = '';
  let editorError = '';
  let characterCount = 0;

  $: characterCount = serializeProfileSkills(skills).length;
  $: valid = characterCount <= 5000 && skills.every((skill) => skill.trim().length > 0) &&
    new Set(skills.map((skill) => skill.trim().normalize('NFKC').toLocaleLowerCase())).size === skills.length;

  $: if (value !== lastSyncedValue) {
    skills = parseProfileSkills(value);
    lastSyncedValue = value;
  }

  function commit(next: string[]) {
    skills = next;
    const serialized = serializeProfileSkills(next);
    lastSyncedValue = serialized;
    value = serialized;
    editorError = '';
  }

  function update(index: number, nextValue: string) {
    commit(updateProfileSkill(skills, index, nextValue));
  }

  function addSkill() {
    const trimmed = newSkill.trim();
    if (!trimmed) {
      editorError = 'Enter a skill before adding it.';
      return;
    }
    const next = addProfileSkill(skills, trimmed);
    if (next === skills) {
      editorError = skills.some((skill) => skill.trim().normalize('NFKC').toLocaleLowerCase() === trimmed.normalize('NFKC').toLocaleLowerCase())
        ? 'That skill is already in your profile.'
        : 'The skill could not be added.';
      return;
    }
    if (serializeProfileSkills(next).length > 5000) {
      editorError = 'Skills exceed the 5,000-character profile limit.';
      return;
    }
    commit(next);
    newSkill = '';
  }

  function removeSkill(index: number) {
    commit(skills.filter((_, currentIndex) => currentIndex !== index));
  }
</script>

<section class="skills-editor" aria-label="Structured profile skills">
  <p class="editor-help">Keep each skill specific and accurate. Add only skills you can comfortably discuss or demonstrate.</p>
  <p class:over-limit={!valid} class="character-count" aria-live="polite">{skills.length} skills · {characterCount.toLocaleString()} / 5,000 characters</p>
  {#if !valid}
    <p class="editor-error" role="alert">Complete or remove blank skills, remove duplicates, or shorten the list before saving.</p>
  {/if}
  {#if skills.length}
    <div class="skill-list">
      {#each skills as skill, index}
        <div class="skill-row">
          <label class="sr-only" for="profile-skill-{index}">Skill {index + 1}</label>
          <input
            id="profile-skill-{index}"
            value={skill}
            maxlength="120"
            placeholder="Skill or tool"
            disabled={disabled}
            on:input={(event) => update(index, event.currentTarget.value)}
          />
          <button type="button" class="remove" aria-label="Remove {skill}" disabled={disabled} on:click={() => removeSkill(index)}>Remove</button>
        </div>
      {/each}
    </div>
  {:else}
    <p class="empty">No skills have been added.</p>
  {/if}
  <div class="add-skill">
    <label class="sr-only" for="profile-new-skill">Add a skill</label>
    <input
      id="profile-new-skill"
      bind:value={newSkill}
      maxlength="120"
      placeholder="Add a skill or tool"
      disabled={disabled}
      on:keydown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          addSkill();
        }
      }}
    />
    <button type="button" class="add" disabled={disabled} on:click={addSkill}>Add skill</button>
  </div>
  {#if editorError}<p class="editor-error" role="alert">{editorError}</p>{/if}
</section>

<style>
  .skills-editor { display: grid; gap: 9px; }
  .editor-help, .empty { margin: 0; color: var(--mx-muted); font-size: 12px; }
  .character-count { margin: 0; color: var(--mx-muted); font-size: 10px; text-align: right; }
  .character-count.over-limit, .editor-error { color: var(--mx-danger); }
  .editor-error { margin: 0; font-size: 11px; }
  .skill-list { display: grid; gap: 7px; }
  .skill-row, .add-skill { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; }
  .skill-row input, .add-skill input { min-width: 0; }
  .skill-row button, .add-skill button { min-height: 38px; padding: 7px 11px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-control); background: var(--mx-surface); color: var(--mx-text); font-size: 11px; font-weight: 650; }
  .skill-row .remove { color: var(--mx-danger); }
  .add-skill .add { border-color: var(--mx-accent); color: var(--mx-accent-strong); }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  @media (max-width: 600px) {
    .skill-row, .add-skill { grid-template-columns: minmax(0, 1fr); }
    .skill-row button, .add-skill button { justify-self: start; }
  }
</style>
