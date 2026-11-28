<script lang="ts">
  export let as:'section'|'article'|'div'='section';
  export let padding:'sm'|'md'|'lg'='md';
  export let className='';
</script>
<svelte:element this={as} class={['ui-card','ui-card--'+padding,className].filter(Boolean).join(' ')}><slot/></svelte:element>
<style>
.ui-card{min-width:0;border:1px solid var(--mx-border);border-radius:var(--mx-radius-card);background:var(--mx-surface);color:var(--mx-text);box-shadow:var(--mx-shadow-soft)}
.ui-card--sm{padding:12px}.ui-card--md{padding:18px}.ui-card--lg{padding:24px}
</style>