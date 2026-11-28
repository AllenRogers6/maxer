<script lang="ts">
  export let tone:'neutral'|'success'|'warning'|'danger'|'info'='neutral';
  export let size:'sm'|'md'='sm';
</script>
<span class={['ui-badge','ui-badge--'+tone,'ui-badge--'+size].join(' ')}><slot/></span>
<style>
.ui-badge{display:inline-flex;align-items:center;gap:5px;width:max-content;max-width:100%;border:1px solid transparent;border-radius:999px;font-weight:700;line-height:1.25}
.ui-badge--sm{padding:4px 8px;font-size:11px}.ui-badge--md{padding:6px 10px;font-size:12px}
.ui-badge--neutral{border-color:var(--mx-border);background:var(--mx-surface-muted);color:var(--mx-muted)}.ui-badge--success{border-color:color-mix(in srgb,var(--mx-success) 28%,var(--mx-border));background:var(--mx-success-soft);color:var(--mx-success)}.ui-badge--warning{border-color:color-mix(in srgb,var(--mx-warning) 28%,var(--mx-border));background:var(--mx-warning-soft);color:var(--mx-warning)}.ui-badge--danger{border-color:color-mix(in srgb,var(--mx-danger) 28%,var(--mx-border));background:var(--mx-danger-soft);color:var(--mx-danger)}.ui-badge--info{border-color:color-mix(in srgb,var(--mx-info) 28%,var(--mx-border));background:var(--mx-info-soft);color:var(--mx-info)}
</style>