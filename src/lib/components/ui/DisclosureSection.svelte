<script lang="ts">
  import { onMount } from 'svelte';

  export let id: string;
  export let title: string;
  export let summary: string;
  export let tier: 'more' | 'advanced' = 'more';
  export let description = '';
  export let defaultOpen = false;

  let expanded = defaultOpen;
  let contentId = id + '-content';

  function preferenceKey() {
    return 'maxer-disclosure-v1:' + id;
  }

  function readPreference() {
    try {
      const saved = window.localStorage.getItem(preferenceKey());
      if (saved === 'open' || saved === 'closed') return saved === 'open';
    } catch {
      // Browser storage is optional.
    }
    try {
      const settings = window.localStorage.getItem('maxer-interface-preferences-v1');
      if (settings && JSON.parse(settings)?.mode === 'advanced') return true;
    } catch {
      // Use the recommended collapsed state when saved preferences are invalid.
    }
    return defaultOpen;
  }

  function persist(event: Event) {
    const details = event.currentTarget;
    if (!(details instanceof HTMLDetailsElement)) return;
    expanded = details.open;
    try {
      window.localStorage.setItem(preferenceKey(), expanded ? 'open' : 'closed');
    } catch {
      // Keep the disclosure usable for this session.
    }
  }

  function syncMode() {
    try {
      if (window.localStorage.getItem(preferenceKey()) === null) expanded = readPreference();
    } catch {
      expanded = readPreference();
    }
  }

  onMount(() => {
    expanded = readPreference();
    window.addEventListener('maxer-ui-preferences-change', syncMode);
    return () => window.removeEventListener('maxer-ui-preferences-change', syncMode);
  });
</script>

<details id={id} class="mx-disclosure" class:mx-disclosure--advanced={tier === 'advanced'} open={expanded} ontoggle={persist}>
  <summary aria-controls={contentId} aria-expanded={expanded}>
    <span class="mx-disclosure-copy">
      <span class="mx-disclosure-title">{title}</span>
      <span class="mx-disclosure-summary">{summary}</span>
    </span>
    <span class="mx-disclosure-tier">{tier === 'advanced' ? 'Advanced' : 'More options'}</span>
    <span class="mx-disclosure-chevron" aria-hidden="true">⌄</span>
  </summary>
  {#if description}<p class="mx-disclosure-description">{description}</p>{/if}
  <div class="mx-disclosure-content" id={contentId}><slot /></div>
</details>
