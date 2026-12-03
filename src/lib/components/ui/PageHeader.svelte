<script lang="ts">
  export let title:string;
  export let description='';
</script>
<header class="ui-page-header"><div><h1>{title}</h1>{#if description}<p class="ui-page-description">{description}</p>{/if}</div><div class="ui-page-actions"><slot name="actions"/></div></header>
<style>
.ui-page-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  margin: 0 0 26px;
  padding: 0 0 20px;
  border-bottom: 1px solid var(--mx-border);
}
.ui-page-header h1 {
  margin: 0;
  color: var(--mx-text);
  font-size: clamp(25px, 2.1vw, 31px);
  font-weight: 680;
  letter-spacing: -.04em;
  line-height: 1.15;
}
.ui-page-description {
  max-width: 68ch;
  margin: 8px 0 0;
  color: var(--mx-muted);
  font-size: 13px;
  line-height: 1.55;
}
.ui-page-actions {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
}
@media (max-width: 900px) {
  .ui-page-header {
    align-items: flex-start;
    flex-direction: column;
    gap: 12px;
    padding-bottom: 16px;
  }
  .ui-page-actions { width: 100%; }
}
</style>
