<script lang="ts">
  import { onMount } from 'svelte';

  type ProficiencyLevel = '' | 'foundational' | 'working' | 'proficient' | 'advanced';
  type EvidenceOption = {
    id: string;
    entryType: 'experience_bullet' | 'project';
    title: string | null;
    organization: string | null;
    value: string;
    sourceText: string;
  };
  type SkillRecord = {
    id: string;
    skill: string;
    category: string | null;
    proficiencyLevel: Exclude<ProficiencyLevel, ''> | null;
    proficiencyConfirmedAt: string | null;
    evidence: EvidenceOption[];
  };
  type SkillDraft = { proficiencyLevel: ProficiencyLevel; evidenceEntryIds: string[] };

  let skills: SkillRecord[] = [];
  let evidenceOptions: EvidenceOption[] = [];
  let drafts: Record<string, SkillDraft> = {};
  let reviewed: Record<string, boolean> = {};
  let loading = true;
  let savingId = '';
  let errorMessage = '';
  let notice = '';

  function initializeDrafts(records: SkillRecord[]) {
    drafts = Object.fromEntries(records.map((skill) => [skill.id, {
      proficiencyLevel: skill.proficiencyLevel ?? '',
      evidenceEntryIds: skill.evidence.map((entry) => entry.id)
    }]));
    reviewed = {};
  }

  async function loadEvidence() {
    loading = true;
    errorMessage = '';
    try {
      const response = await fetch('/api/profile/skill-evidence', { cache: 'no-store' });
      const result = await response.json() as {
        skills?: SkillRecord[];
        evidenceOptions?: EvidenceOption[];
        error?: string;
      };
      if (!response.ok || !result.skills || !result.evidenceOptions) {
        throw new Error(result.error ?? 'Skill evidence could not be loaded.');
      }
      skills = result.skills;
      evidenceOptions = result.evidenceOptions;
      initializeDrafts(skills);
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Skill evidence could not be loaded.';
    } finally {
      loading = false;
    }
  }

  function updateLevel(id: string, value: ProficiencyLevel) {
    const current = drafts[id];
    if (!current) return;
    drafts = { ...drafts, [id]: { ...current, proficiencyLevel: value } };
    reviewed = { ...reviewed, [id]: false };
  }

  function updateEvidence(id: string, evidenceId: string, checked: boolean) {
    const current = drafts[id];
    if (!current) return;
    const evidenceEntryIds = checked
      ? [...current.evidenceEntryIds, evidenceId]
      : current.evidenceEntryIds.filter((entryId) => entryId !== evidenceId);
    drafts = { ...drafts, [id]: { ...current, evidenceEntryIds } };
    reviewed = { ...reviewed, [id]: false };
  }

  async function saveSkill(id: string) {
    const draft = drafts[id];
    if (!draft || savingId) return;
    savingId = id;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/profile/skill-evidence', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          skillEntryId: id,
          proficiencyLevel: draft.proficiencyLevel || null,
          evidenceEntryIds: draft.evidenceEntryIds,
          reviewed: reviewed[id] === true
        })
      });
      const result = await response.json() as {
        skill?: SkillRecord;
        skills?: SkillRecord[];
        evidenceOptions?: EvidenceOption[];
        error?: string;
      };
      if (!response.ok || !result.skill || !result.skills || !result.evidenceOptions) {
        throw new Error(result.error ?? 'Skill evidence could not be saved.');
      }
      skills = result.skills;
      evidenceOptions = result.evidenceOptions;
      const saved = result.skill;
      drafts = {
        ...drafts,
        [id]: {
          proficiencyLevel: saved.proficiencyLevel ?? '',
          evidenceEntryIds: saved.evidence.map((entry) => entry.id)
        }
      };
      reviewed = { ...reviewed, [id]: false };
      notice = 'Saved self-assessment and evidence for ' + saved.skill + '.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Skill evidence could not be saved.';
    } finally {
      savingId = '';
    }
  }

  function optionLabel(option: EvidenceOption): string {
    const heading = option.title || option.value.split(/\r?\n/, 1)[0] || 'Profile evidence';
    return option.entryType === 'project'
      ? 'Project · ' + heading
      : [heading, option.organization].filter(Boolean).join(' · ');
  }

  onMount(() => {
    void loadEvidence();
  });
</script>

<section class="profile-skill-evidence" aria-labelledby="profile-skill-evidence-title">
  <div>
    <h3 id="profile-skill-evidence-title">Skill proficiency and supporting evidence</h3>
    <p class="fine-print">Choose a proficiency level you can personally stand behind, then link the specific work-history bullets or projects that demonstrate the skill. These are self-assessments and user-selected evidence links. They do not represent independent skill tests, credential verification, or employer confirmation of work history.</p>
  </div>

  {#if loading}
    <p role="status">Loading skill evidence…</p>
  {:else if !skills.length}
    <p class="fine-print">No structured skills are available. Add skills to your confirmed profile first.</p>
  {:else}
    {#if notice}<p class="notice" role="status">{notice}</p>{/if}
    {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
    <div class="skill-evidence-list">
      {#each skills as skill (skill.id)}
        <article class="skill-evidence-item">
          <div class="skill-evidence-heading">
            <div>
              <strong>{skill.skill}</strong>
              <small>{skill.category ?? 'Profile skill'}</small>
            </div>
            <span class="skill-evidence-status">
              {#if skill.proficiencyConfirmedAt}
                Self-assessed {new Date(skill.proficiencyConfirmedAt).toLocaleDateString()}
              {:else}
                Proficiency not assessed
              {/if}
            </span>
          </div>

          <label for={'skill-level-' + skill.id}>Self-assessed proficiency</label>
          <select
            id={'skill-level-' + skill.id}
            value={drafts[skill.id]?.proficiencyLevel ?? ''}
            onchange={(event) => updateLevel(skill.id, event.currentTarget.value as ProficiencyLevel)}
            disabled={savingId !== ''}
          >
            <option value="">Not assessed</option>
            <option value="foundational">Foundational — basic knowledge or guided tasks</option>
            <option value="working">Working — can complete common tasks independently</option>
            <option value="proficient">Proficient — consistent independent use in real work</option>
            <option value="advanced">Advanced — handles complex work or guides others</option>
          </select>

          <fieldset>
            <legend>Evidence that demonstrates this skill</legend>
            {#if evidenceOptions.length}
              <div class="skill-evidence-options">
                {#each evidenceOptions as option (option.id)}
                  <label class="skill-evidence-option">
                    <input
                      type="checkbox"
                      checked={drafts[skill.id]?.evidenceEntryIds.includes(option.id) ?? false}
                      onchange={(event) => updateEvidence(skill.id, option.id, event.currentTarget.checked)}
                      disabled={savingId !== ''}
                    />
                    <span>
                      <strong>{optionLabel(option)}</strong>
                      <small>{option.sourceText}</small>
                    </span>
                  </label>
                {/each}
              </div>
            {:else}
              <p class="fine-print">Add work-history bullets or project records to link supporting evidence.</p>
            {/if}
          </fieldset>

          <label class="skill-evidence-review">
            <input
              type="checkbox"
              checked={reviewed[skill.id] === true}
              onchange={(event) => reviewed = { ...reviewed, [skill.id]: event.currentTarget.checked }}
              disabled={savingId !== ''}
            />
            I reviewed this level and these evidence links; they accurately represent my experience.
          </label>
          <div class="skill-evidence-footer">
            <small>{drafts[skill.id]?.evidenceEntryIds.length ?? 0} evidence records linked</small>
            <button class="secondary" type="button" onclick={() => saveSkill(skill.id)} disabled={savingId !== '' || reviewed[skill.id] !== true}>
              {savingId === skill.id ? 'Saving…' : 'Save skill evidence'}
            </button>
          </div>
        </article>
      {/each}
    </div>
  {/if}
</section>

<style>
  .profile-skill-evidence { display: grid; gap: 14px; margin-top: 18px; }
  .profile-skill-evidence h3 { margin: 0 0 5px; }
  .profile-skill-evidence p { margin-bottom: 0; }
  .skill-evidence-list { display: grid; gap: 10px; }
  .skill-evidence-item { display: grid; gap: 10px; min-width: 0; padding: 14px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface); }
  .skill-evidence-heading, .skill-evidence-footer { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
  .skill-evidence-heading > div { display: grid; gap: 3px; }
  .skill-evidence-heading small, .skill-evidence-status, .skill-evidence-footer small { color: var(--mx-muted); font-size: 11px; }
  .skill-evidence-item > label:not(.skill-evidence-review) { margin: 0; }
  .skill-evidence-item select { max-width: 100%; }
  .skill-evidence-item fieldset { display: grid; gap: 8px; min-width: 0; margin: 0; padding: 10px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-control); }
  .skill-evidence-item legend { padding-inline: 5px; font-size: 12px; font-weight: 700; }
  .skill-evidence-options { display: grid; gap: 6px; max-height: 300px; overflow: auto; }
  .skill-evidence-option { display: grid; grid-template-columns: 20px minmax(0, 1fr); align-items: start; gap: 9px; margin: 0; padding: 8px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-control); background: var(--mx-surface); }
  .skill-evidence-option span { display: grid; min-width: 0; gap: 3px; }
  .skill-evidence-option strong { font-size: 12px; }
  .skill-evidence-option small { color: var(--mx-muted); font-size: 11px; font-weight: 450; overflow-wrap: anywhere; white-space: pre-wrap; }
  .skill-evidence-review { display: grid; grid-template-columns: 20px minmax(0, 1fr); align-items: start; gap: 8px; margin: 0; }
  .skill-evidence-review input { margin-top: 2px; }
  .skill-evidence-footer { justify-content: flex-end; }
  .skill-evidence-footer small { margin-right: auto; }
</style>
