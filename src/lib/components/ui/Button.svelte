<script lang="ts">
  export let variant:'primary'|'secondary'|'quiet'|'danger'='primary';
  export let type:'button'|'submit'|'reset'='button';
  export let size:'sm'|'md'|'lg'='md';
  export let disabled=false;
  export let loading=false;
  export let ariaLabel:string|undefined=undefined;
  export let onclick:((event:MouseEvent)=>void)|undefined=undefined;
  export let className='';
</script>
<button {type} disabled={disabled || loading} {onclick} aria-label={ariaLabel} aria-busy={loading} class={['ui-button','ui-button--'+variant,'ui-button--'+size,className].filter(Boolean).join(' ')}>{#if loading}<span class="ui-button-spinner" aria-hidden="true"></span>{/if}<slot/></button>
<style>
.ui-button{display:inline-flex;min-height:44px;align-items:center;justify-content:center;gap:.5rem;padding:9px 14px;border:1px solid transparent;border-radius:var(--mx-radius-control);font:inherit;font-size:13px;font-weight:700;line-height:1.2;cursor:pointer;transition:background var(--mx-motion-fast) var(--mx-ease-standard),border-color var(--mx-motion-fast) var(--mx-ease-standard),transform var(--mx-motion-fast) var(--mx-ease-standard),opacity var(--mx-motion-fast) var(--mx-ease-standard)}
.ui-button--sm{padding:8px 11px;font-size:12px}.ui-button--md{padding:9px 14px;font-size:13px}.ui-button--lg{padding:11px 18px;font-size:14px;min-height:48px}
.ui-button--primary{background:var(--mx-accent);color:var(--mx-accent-foreground)}.ui-button--primary:hover:not(:disabled){background:var(--mx-accent-hover)}
.ui-button--secondary{border-color:var(--mx-border);background:var(--mx-accent-soft);color:var(--mx-text)}.ui-button--secondary:hover:not(:disabled){border-color:var(--mx-border-strong);background:var(--mx-surface-muted)}.ui-button--quiet{border-color:var(--mx-border);background:var(--mx-surface);color:var(--mx-text)}.ui-button--quiet:hover:not(:disabled){border-color:var(--mx-border-strong);background:var(--mx-surface-muted)}.ui-button--danger{background:var(--mx-danger);color:var(--mx-danger-foreground)}.ui-button--danger:hover:not(:disabled){filter:brightness(.94)}
.ui-button:focus-visible{outline:3px solid var(--mx-focus);outline-offset:3px}.ui-button:active:not(:disabled){transform:translateY(1px)}.ui-button:disabled{cursor:not-allowed;opacity:.55}.ui-button-spinner{width:14px;height:14px;flex:0 0 14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:ui-button-spin .7s linear infinite}@keyframes ui-button-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.ui-button{transition:none}.ui-button-spinner{animation:none;border-right-color:currentColor}}
</style>