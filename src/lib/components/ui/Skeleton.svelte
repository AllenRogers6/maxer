<script lang="ts">
  export let rows=3;
  export let height='12px';
  export let className='';
</script>
<div class={['ui-skeleton-group',className].filter(Boolean).join(' ')} role="status" aria-live="polite" aria-label="Loading content" aria-busy="true">
  <span class="sr-only">Loading content</span>
  {#each Array.from({length:Math.max(1,rows)}) as _,index}<span class="ui-skeleton" aria-hidden="true" style={'height:'+height+';width:'+(index===rows-1?'62%':'100%')}></span>{/each}
</div>
<style>
.ui-skeleton-group{display:grid;gap:10px}.ui-skeleton{display:block;max-width:100%;border-radius:7px;background:linear-gradient(90deg,var(--mx-surface-muted),color-mix(in srgb,var(--mx-surface-muted) 55%,var(--mx-surface)),var(--mx-surface-muted));background-size:200% 100%;animation:ui-shimmer 1.25s ease-in-out infinite}
@keyframes ui-shimmer{from{background-position:100% 0}to{background-position:-100% 0}}
@media(prefers-reduced-motion:reduce){.ui-skeleton{animation:none;background:var(--mx-surface-muted)}}
</style>