<script lang="ts">
  import { onMount } from 'svelte';
  import { type IconKey, type IconStyle } from '#lib/ui/icons.js';
  import { subscribeIconPreferences } from '#lib/ui/icon-runtime.js';
  export let name = 'circle';
  export let iconKey: IconKey | undefined = undefined;
  export let size = 20;
  let currentName = name;
  let currentStyle: IconStyle = 'rounded';

  $: if (!iconKey) currentName = name;

  onMount(() => subscribeIconPreferences((preferences) => {
    currentName = iconKey ? preferences[iconKey] : name;
    currentStyle = preferences.style;
  }));
</script>

<style>
  .mx-icon-svg { display: inline-block; flex: 0 0 auto; vertical-align: middle; }
</style>

{#if currentName === 'expand_more'}
  <svg class={'mx-icon mx-icon-svg material-symbols-' + currentStyle} data-icon-key={iconKey} style={'width:' + size + 'px;height:' + size + 'px'} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
{:else if currentName === 'checklist'}
  <svg class={'mx-icon mx-icon-svg material-symbols-' + currentStyle} data-icon-key={iconKey} style={'width:' + size + 'px;height:' + size + 'px'} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="m3.5 6.5 1.5 1.5 2.5-3M10 7h10M3.5 12.5 5 14l2.5-3M10 13h10M3.5 18.5 5 20l2.5-3M10 19h10" />
  </svg>
{:else}
  <span class={'mx-icon material-symbols-' + currentStyle} data-icon-key={iconKey} style={'font-size:' + size + 'px'} aria-hidden="true">{currentName}</span>
{/if}
