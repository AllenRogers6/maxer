<script lang="ts">
  export let progress: {
    resumeReady: boolean;
    preferencesReady: boolean;
    sourcesReady: boolean;
  };
  export let hasSearched = false;
  import Icon from '#lib/components/ui/Icon.svelte';

  $: steps = [
    { title: 'Add or confirm your resume', detail: 'Give Maxer accurate work history and skills for matching.', href: '/resumes#profile', complete: progress.resumeReady, icon: 'description' },
    { title: 'Set your job preferences', detail: 'Choose titles, location, employment type, and other filters.', href: '/preferences#settings-search-intent', complete: progress.preferencesReady, icon: 'tune' },
    { title: 'Connect job sources', detail: 'Enable permitted employer boards and public feeds.', href: '/sources', complete: progress.sourcesReady, icon: 'travel_explore' },
    { title: 'Run your first search', detail: 'Search across the sources you enabled and compare matches.', href: '/#search-query', complete: hasSearched, icon: 'search' }
  ];
  $: completeCount = steps.filter((step) => step.complete).length;
  $: progressPercent = Math.round(completeCount / steps.length * 100);
</script>

{#if completeCount < steps.length}
  <section class="onboarding-panel" aria-labelledby="onboarding-title">
    <div class="onboarding-header">
      <div>
        <p class="eyebrow">GETTING STARTED</p>
        <h2 id="onboarding-title">Set up your job-search workspace</h2>
        <p class="muted">Complete these steps to get more relevant matches and keep application preparation organized.</p>
      </div>
      <span class="onboarding-progress-label">{completeCount} of {steps.length} complete</span>
    </div>
    <div class="onboarding-progress-track" role="progressbar" aria-label="Workspace setup progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progressPercent}>
      <span style={'transform:scaleX(' + (progressPercent / 100) + ')'}></span>
    </div>
    <ol class="onboarding-steps">
      {#each steps as step, index}
        <li class:complete={step.complete}>
          <span class="onboarding-step-number" aria-hidden="true">{#if step.complete}<Icon name="check" size={17} />{:else}{index + 1}{/if}</span>
          <div class="onboarding-step-copy">
            <strong><Icon name={step.icon} size={15} /> {step.title}</strong>
            <small>{step.detail}</small>
          </div>
          {#if step.complete}
            <span class="onboarding-step-state">Complete</span>
          {:else}
            <a href={step.href} aria-label={'Continue: ' + step.title}>Continue <Icon name="arrow_forward" size={15} /></a>
          {/if}
        </li>
      {/each}
    </ol>
  </section>
{/if}
