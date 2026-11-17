<script lang="ts">
  export let tone:'neutral'|'success'|'warning'|'danger'|'info'='neutral';
  export let size:'sm'|'md'='sm';
</script>
<span class={['ui-badge','ui-badge--'+tone,'ui-badge--'+size].join(' ')}><slot/></span>
<style>
.ui-badge{display:inline-flex;align-items:center;gap:5px;width:max-content;max-width:100%;border:1px solid transparent;border-radius:999px;font-weight:700;line-height:1.25}
.ui-badge--sm{padding:4px 8px;font-size:10px}.ui-badge--md{padding:6px 10px;font-size:12px}
.ui-badge--neutral{border-color:var(--mx-border);background:var(--mx-surface-muted);color:var(--mx-muted)}.ui-badge--success{background:#E8F5EF;color:#176348}.ui-badge--warning{background:#FFF4E5;color:#81520B}.ui-badge--danger{background:#FCEBEC;color:#9F252D}.ui-badge--info{background:#EAF2FF;color:#244F9E}
:global(html[data-theme=dark]) .ui-badge--success{background:#183C31;color:#B7E5CB}:global(html[data-theme=dark]) .ui-badge--warning{background:#44331A;color:#F0D3A2}:global(html[data-theme=dark]) .ui-badge--danger{background:#482326;color:#F3C1C5}:global(html[data-theme=dark]) .ui-badge--info{background:#1D3150;color:#C5D8FC}
</style>