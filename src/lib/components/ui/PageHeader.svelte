<script lang="ts">
  export let eyebrow='';
  export let title:string;
  export let description='';
</script>
<header class="ui-page-header"><div>{#if eyebrow}<p class="ui-page-eyebrow">{eyebrow}</p>{/if}<h1>{title}</h1>{#if description}<p class="ui-page-description">{description}</p>{/if}</div><div class="ui-page-actions"><slot name="actions"/></div></header>
<style>
.ui-page-header{display:flex;align-items:flex-end;justify-content:space-between;gap:22px;margin:0 0 26px}.ui-page-header h1{margin:0;color:var(--mx-text);font-size:clamp(28px,4vw,38px);letter-spacing:-.045em}.ui-page-eyebrow{margin:0 0 8px;color:var(--mx-accent);font-size:10px;font-weight:800;letter-spacing:.13em}.ui-page-description{margin:8px 0 0;color:var(--mx-muted);font-size:13px;line-height:1.55}.ui-page-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
@media(max-width:650px){.ui-page-header{align-items:flex-start;flex-direction:column}}
</style>