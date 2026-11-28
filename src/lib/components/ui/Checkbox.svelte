<script lang="ts">
  export let checked=false;
  export let label='';
  export let disabled=false;
  export let name='';
  export let value='on';
  export let onchange:((checked:boolean)=>void)|undefined=undefined;
</script>
<label class="ui-checkbox" class:disabled>
  <input type="checkbox" {name} {value} {disabled} bind:checked onchange={()=>onchange?.(checked)}/>
  <span class="ui-checkbox-mark" aria-hidden="true"></span><span class="ui-checkbox-label"><slot>{label}</slot></span>
</label>
<style>
.ui-checkbox{display:inline-flex;min-height:44px;align-items:center;gap:10px;padding-block:8px;color:var(--mx-text);cursor:pointer;font-size:13px;font-weight:550}.ui-checkbox input{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}
.ui-checkbox-mark{display:grid;width:18px;height:18px;flex:0 0 18px;place-items:center;border:1.5px solid var(--mx-border);border-radius:50%;background:var(--mx-surface);transition:background .14s ease,border-color .14s ease,transform .14s ease}
.ui-checkbox-mark::after{width:7px;height:4px;border-bottom:2px solid var(--mx-accent-foreground);border-left:2px solid var(--mx-accent-foreground);content:'';opacity:0;transform:rotate(-45deg) scale(.6);transition:opacity .14s ease,transform .14s ease}
.ui-checkbox input:checked+.ui-checkbox-mark{border-color:var(--mx-accent);background:var(--mx-accent)}.ui-checkbox input:checked+.ui-checkbox-mark::after{opacity:1;transform:rotate(-45deg) scale(1)}
.ui-checkbox input:focus-visible+.ui-checkbox-mark{outline:3px solid color-mix(in srgb,var(--mx-focus) 30%,transparent);outline-offset:3px}.ui-checkbox.disabled{cursor:not-allowed;opacity:.55}.ui-checkbox:has(input:disabled){cursor:not-allowed}
</style>