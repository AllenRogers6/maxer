<script lang="ts">
  export let open = false;
  export let title = 'Dialog';
  export let description = '';
  export let closeOnBackdrop = true;
  export let onclose: (() => void) | undefined = undefined;
  let dialog: HTMLDialogElement;

  $: if (dialog) {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }

  function close() {
    if (!open) return;
    open = false;
    onclose?.();
  }

  function handleCancel(event: Event) {
    event.preventDefault();
    close();
  }

  function handleClose() {
    if (open) close();
  }

  function backdropClick(event: MouseEvent) {
    if (closeOnBackdrop && event.target === dialog) close();
  }
</script>

<dialog bind:this={dialog} class="ui-dialog" aria-label={title} oncancel={handleCancel} onclose={handleClose} onclick={backdropClick}>
  <header class="ui-dialog-header">
    <div>
      <h2>{title}</h2>
      {#if description}<p>{description}</p>{/if}
    </div>
    <button type="button" class="ui-dialog-close" aria-label="Close dialog" onclick={close}>×</button>
  </header>
  <div class="ui-dialog-content"><slot /></div>
  <slot name="footer" />
</dialog>

<style>
  .ui-dialog {
    width: min(calc(100% - 24px), 640px);
    max-width: 640px;
    max-height: min(88vh, 900px);
    margin: auto;
    overflow: auto;
    padding: 0;
    border: 1px solid var(--mx-border);
    border-radius: var(--mx-radius-dialog);
    background: var(--mx-surface);
    color: var(--mx-text);
    box-shadow: 0 24px 80px rgb(0 0 0 / 24%);
  }
  .ui-dialog::backdrop {
    background: rgb(9 20 24 / 58%);
    animation: ui-fade-in .14s ease-out;
  }
  .ui-dialog[open] { animation: ui-dialog-in .18s ease-out; }
  .ui-dialog-header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding: 20px 22px;
    border-bottom: 1px solid var(--mx-border);
    background: var(--mx-surface);
  }
  .ui-dialog-header h2 { margin: 0; font-size: 18px; }
  .ui-dialog-header p { margin: 6px 0 0; color: var(--mx-muted); font-size: 12px; }
  .ui-dialog-close {
    width: 34px;
    height: 34px;
    border: 1px solid var(--mx-border);
    border-radius: 9px;
    background: var(--mx-surface-muted);
    color: var(--mx-text);
    font-size: 22px;
    line-height: 1;
  }
  .ui-dialog-content { padding: 20px 22px; }
  @keyframes ui-fade-in { from { opacity: 0; } to { opacity: 1; } }
  @keyframes ui-dialog-in { from { opacity: 0; transform: translateY(8px) scale(.99); } to { opacity: 1; transform: translateY(0) scale(1); } }
  @media (max-width: 600px) {
    .ui-dialog { width: calc(100% - 16px); max-height: 96vh; border-radius: 14px; }
    .ui-dialog-header,.ui-dialog-content { padding: 16px; }
  }
</style>