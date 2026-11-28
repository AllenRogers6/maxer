<script lang="ts">
  import { onMount } from 'svelte';
  import { loadIconPreferences, type IconKey, type IconStyle } from '#lib/ui/icons.js';
  export let name = 'circle';
  export let iconKey: IconKey | undefined = undefined;
  export let size = 20;
  let currentName = name;
  let currentStyle: IconStyle = 'rounded';

  $: if (!iconKey) currentName = name;

  onMount(() => {
    const update = () => {
      const preferences = loadIconPreferences(window.localStorage);
      document.documentElement.dataset.iconStyle = preferences.style;
      currentName = iconKey ? preferences[iconKey] : name;
      currentStyle = preferences.style;
    };
    update();
    window.addEventListener('maxer-icons-change', update);
    return () => window.removeEventListener('maxer-icons-change', update);
  });
</script>

<span class={'mx-icon material-symbols-' + currentStyle} data-icon-key={iconKey} style={'font-size:' + size + 'px'} aria-hidden="true">{currentName}</span>
