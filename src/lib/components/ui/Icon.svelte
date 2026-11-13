<script lang="ts">
  import { onMount } from 'svelte';
  import { loadIconPreferences, type IconKey } from '#lib/ui/icons.js';
  export let name = 'circle';
  export let iconKey: IconKey | undefined = undefined;
  export let size = 20;
  let currentName = name;

  $: if (!iconKey) currentName = name;

  onMount(() => {
    const update = () => {
      currentName = iconKey ? loadIconPreferences(window.localStorage)[iconKey] : name;
    };
    update();
    window.addEventListener('maxer-icons-change', update);
    return () => window.removeEventListener('maxer-icons-change', update);
  });
</script>

<span class="mx-icon material-symbols-rounded" style={'font-size:' + size + 'px'} aria-hidden="true">{currentName}</span>
