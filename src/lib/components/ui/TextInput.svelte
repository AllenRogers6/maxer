<script lang="ts">
  export let id:string;
  export let label='';
  export let value='';
  export let type='text';
  export let placeholder='';
  export let disabled=false;
  export let required=false;
  export let hint='';
  export let error='';
</script>
<label class="ui-field" for={id}>
  {#if label}<span>{label}</span>{/if}
  <input {id} {type} {placeholder} {disabled} {required} bind:value aria-invalid={error?'true':undefined} aria-describedby={hint||error?id+'-help':undefined}/>
  {#if error}<span class="ui-field-error" id={id+'-help'}>{error}</span>{:else if hint}<span class="ui-field-hint" id={id+'-help'}>{hint}</span>{/if}
</label>
<style>
.ui-field{display:grid;gap:7px;color:var(--mx-text);font-size:13px;font-weight:650}.ui-field input{width:100%;min-width:0;min-height:44px;padding:10px 12px;border:1px solid var(--mx-border);border-radius:var(--mx-radius-control);background:var(--mx-surface);color:var(--mx-text)}
.ui-field input:focus-visible{outline:3px solid color-mix(in srgb,var(--mx-focus) 30%,transparent);outline-offset:1px;border-color:var(--mx-focus)}.ui-field-hint{color:var(--mx-muted);font-size:12px;font-weight:400}.ui-field-error{color:var(--mx-danger);font-size:12px}
</style>