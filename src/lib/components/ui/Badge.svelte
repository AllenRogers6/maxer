<script lang="ts">
  export let tone:'neutral'|'success'|'warning'|'danger'|'info'='neutral';
  export let size:'sm'|'md'='sm';
</script>
<span class={['ui-badge','ui-badge--'+tone,'ui-badge--'+size].join(' ')}><slot/></span>
<style>
.ui-badge {
  display: inline-flex;
  width: max-content;
  max-width: 100%;
  min-height: 20px;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border: 1px solid var(--mx-border);
  border-radius: 5px;
  background: var(--mx-surface-muted);
  color: var(--mx-muted);
  font-size: 10px;
  font-weight: 650;
  line-height: 1.25;
}
.ui-badge--sm { padding: 2px 6px; font-size: 10px; }
.ui-badge--md { padding: 3px 7px; font-size: 11px; }
.ui-badge--success { border-color: var(--mx-success); background: var(--mx-success-soft); color: var(--mx-success); }
.ui-badge--warning { border-color: var(--mx-warning); background: var(--mx-warning-soft); color: var(--mx-warning); }
.ui-badge--danger { border-color: var(--mx-danger); background: var(--mx-danger-soft); color: var(--mx-danger); }
.ui-badge--info { border-color: var(--mx-info); background: var(--mx-info-soft); color: var(--mx-info); }
</style>
