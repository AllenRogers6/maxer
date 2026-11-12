<script lang="ts">
  import './app.css';
  import NotificationBridge from '#lib/components/NotificationBridge.svelte';
  import type { LayoutData } from './$types.js';
  export let data: LayoutData;
</script>

<svelte:head>
  <title>Maxer — Job search, organized</title>
  <meta name="description" content="A private, local-first job discovery and application tracker." />
</svelte:head>

{#if data.authenticated}<NotificationBridge data={data} />{/if}
<slot />
