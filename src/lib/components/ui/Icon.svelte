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

<span class={'mx-icon material-symbols-' + currentStyle} data-icon-key={iconKey} style={'font-size:' + size + 'px'} aria-hidden="true">{currentName}</span>
