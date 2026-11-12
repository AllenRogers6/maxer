<script lang="ts">
  export interface BreadcrumbItem{label:string;href?:string}
  export let items:BreadcrumbItem[]=[];
</script>
{#if items.length}<nav class="ui-breadcrumbs" aria-label="Breadcrumb"><ol>{#each items as item,index (item.label)}<li>{#if item.href&&index!==items.length-1}<a href={item.href}>{item.label}</a>{:else}<span aria-current="page">{item.label}</span>{/if}</li>{/each}</ol></nav>{/if}
<style>
.ui-breadcrumbs ol{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 18px;padding:0;list-style:none;color:var(--mx-muted);font-size:11px}.ui-breadcrumbs li:not(:last-child)::after{margin-left:8px;color:var(--mx-border);content:'/'} .ui-breadcrumbs a:hover{color:var(--mx-accent);text-decoration:underline;text-underline-offset:3px}.ui-breadcrumbs [aria-current=page]{color:var(--mx-text);font-weight:700}
</style>