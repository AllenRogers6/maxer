<script lang="ts">
  export let title:string;
  export let description='';
</script>
<header class="ui-page-header"><div><h1>{title}</h1>{#if description}<p class="ui-page-description">{description}</p>{/if}</div><div class="ui-page-actions"><slot name="actions"/></div></header>
<style>
.ui-page-header{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;margin:0 0 28px}.ui-page-header h1{margin:0;color:var(--mx-text);font-size:2rem;font-weight:740;letter-spacing:-.03em;line-height:1.12}.ui-page-description{max-width:72ch;margin:9px 0 0;color:var(--mx-muted);font-size:14px;line-height:1.6}.ui-page-actions{display:flex;flex:0 0 auto;flex-wrap:wrap;align-items:center;gap:8px}
@media(max-width:900px){.ui-page-header{align-items:flex-start;flex-direction:column;gap:14px}.ui-page-header h1{font-size:1.8rem}.ui-page-actions{width:100%}}
</style>