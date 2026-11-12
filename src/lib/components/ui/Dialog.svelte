<script lang="ts">
  export let open=false;
  export let title='Dialog';
  export let description='';
  export let closeOnBackdrop=true;
  export let onclose:(()=>void)|undefined=undefined;
  function close(){open=false;onclose?.()}
  function backdropClick(event:MouseEvent){if(closeOnBackdrop&&event.target===event.currentTarget)close()}
  function manageDialog(node:HTMLDivElement){
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const focusables=()=>Array.from(node.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])'));
    queueMicrotask(()=>focusables()[0]?.focus());
    const onKeydown=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();close();return}
      if(event.key!=='Tab')return;
      const items=focusables();if(!items.length){event.preventDefault();node.focus();return}
      const first=items[0]!,last=items[items.length-1]!;
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
    };
    node.addEventListener('keydown',onKeydown);
    return{destroy(){node.removeEventListener('keydown',onKeydown);previous?.focus()}}
  }
</script>
{#if open}
  <div class="ui-dialog-backdrop" role="presentation" onclick={backdropClick}>
    <div class="ui-dialog" role="dialog" aria-modal="true" aria-label={title} aria-describedby={description?'ui-dialog-description':undefined} tabindex="-1" use:manageDialog>
      <header class="ui-dialog-header"><div><h2>{title}</h2>{#if description}<p id="ui-dialog-description">{description}</p>{/if}</div><button type="button" class="ui-dialog-close" aria-label="Close dialog" onclick={close}>×</button></header>
      <div class="ui-dialog-content"><slot/></div><slot name="footer"/>
    </div>
  </div>
{/if}
<style>
.ui-dialog-backdrop{position:fixed;z-index:1000;inset:0;display:grid;place-items:center;padding:20px;background:rgb(9 20 24 / 58%);animation:ui-fade-in .14s ease-out}
.ui-dialog{width:min(100%,640px);max-height:min(88vh,900px);overflow:auto;border:1px solid var(--mx-border);border-radius:var(--mx-radius-dialog);background:var(--mx-surface);color:var(--mx-text);box-shadow:0 24px 80px rgb(0 0 0 / 24%);animation:ui-dialog-in .18s ease-out}
.ui-dialog-header{position:sticky;top:0;z-index:1;display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:20px 22px;border-bottom:1px solid var(--mx-border);background:var(--mx-surface)}
.ui-dialog-header h2{margin:0;font-size:18px}.ui-dialog-header p{margin:6px 0 0;color:var(--mx-muted);font-size:12px}.ui-dialog-close{width:34px;height:34px;border:1px solid var(--mx-border);border-radius:9px;background:var(--mx-surface-muted);color:var(--mx-text);font-size:22px;line-height:1}.ui-dialog-content{padding:20px 22px}
@keyframes ui-fade-in{from{opacity:0}to{opacity:1}}@keyframes ui-dialog-in{from{opacity:0;transform:translateY(8px) scale(.99)}to{opacity:1;transform:translateY(0) scale(1)}}
@media(max-width:600px){.ui-dialog-backdrop{padding:8px}.ui-dialog{width:100%;max-height:96vh;border-radius:14px}}
</style>