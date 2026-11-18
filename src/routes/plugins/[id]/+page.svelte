<script lang="ts">
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import type { PageData } from './$types.js';

  export let data: PageData;
</script>

<svelte:head>
  <title>{data.plugin.name} · Maxer plugin</title>
</svelte:head>

<main class="content standalone">
  <PageHeader eyebrow="USER PLUGIN" title={data.plugin.name} description={data.plugin.description || 'A custom extension installed in this Maxer workspace.'}>
    <svelte:fragment slot="actions"><Badge>v{data.plugin.version}</Badge></svelte:fragment>
  </PageHeader>
  <p class="fine-print">This page is rendered inside the plugin's isolated browser sandbox. Plugin capabilities are limited to the permissions granted in Plugin Manager.</p>
</main>
