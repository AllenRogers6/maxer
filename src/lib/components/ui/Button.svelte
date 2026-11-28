<script lang="ts">
  export let variant:'primary'|'secondary'|'quiet'|'danger'='primary';
  export let type:'button'|'submit'|'reset'='button';
  export let size:'sm'|'md'|'lg'='md';
  export let disabled=false;
  export let ariaLabel:string|undefined=undefined;
  export let onclick:((event:MouseEvent)=>void)|undefined=undefined;
  export let className='';
</script>
<button {type} {disabled} {onclick} aria-label={ariaLabel} class={['ui-button','ui-button--'+variant,'ui-button--'+size,className].filter(Boolean).join(' ')}><slot/></button>
<style>
.ui-button{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;border:1px solid transparent;border-radius:var(--mx-radius-control);font:inherit;font-weight:700;cursor:pointer;transition:background .16s ease,border-color .16s ease,transform .16s ease,box-shadow .16s ease}
.ui-button--sm{min-height:32px;padding:6px 10px;font-size:12px}.ui-button--md{min-height:40px;padding:9px 14px;font-size:13px}.ui-button--lg{min-height:46px;padding:11px 18px;font-size:14px}
.ui-button--primary{background:var(--mx-accent);color:var(--mx-accent-foreground)}.ui-button--primary:hover:not(:disabled){filter:brightness(.94);transform:translateY(-1px)}
.ui-button--secondary{border-color:var(--mx-border);background:var(--mx-accent-soft);color:var(--mx-text)}.ui-button--quiet{border-color:var(--mx-border);background:var(--mx-surface);color:var(--mx-muted)}.ui-button--danger{background:var(--mx-danger);color:var(--mx-danger-foreground)}
.ui-button:focus-visible{outline:3px solid var(--mx-focus);outline-offset:3px}.ui-button:disabled{cursor:not-allowed;opacity:.55}
</style>