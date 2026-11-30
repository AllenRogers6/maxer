<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '#lib/components/ui/Icon.svelte';

  let {
    open = $bindable(false),
    title = 'Dialog',
    description = '',
    wide = false,
    closeOnBackdrop = true,
    onclose,
    children,
    footer
  }: {
    open?: boolean;
    title?: string;
    description?: string;
    wide?: boolean;
    closeOnBackdrop?: boolean;
    onclose?: (() => void) | undefined;
    children?: Snippet;
    footer?: Snippet;
  } = $props();

  const dialogId = $props.id();
  let dialog = $state<HTMLDialogElement>();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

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

<dialog bind:this={dialog} class="ui-dialog" class:wide aria-labelledby={dialogId + '-title'} aria-describedby={description ? dialogId + '-description' : undefined} oncancel={handleCancel} onclose={handleClose} onclick={backdropClick}>
  <header class="ui-dialog-header">
    <div>
      <h2 id={dialogId + '-title'}>{title}</h2>
      {#if description}<p id={dialogId + '-description'}>{description}</p>{/if}
    </div>
    <button type="button" class="ui-dialog-close" aria-label="Close dialog" onclick={close}><Icon name="close" size={19} /></button>
  </header>
  <div class="ui-dialog-content">{@render children?.()}</div>
  {@render footer?.()}
</dialog>

<style>
  .ui-dialog {
    width: min(calc(100% - var(--mx-space-6)), var(--mx-dialog-width));
    max-width: var(--mx-dialog-width);
    max-height: min(88dvh, var(--mx-dialog-max-height));
    margin: auto;
    overflow: auto;
    padding: 0;
    border: var(--mx-dialog-border-width) solid var(--mx-border);
    border-radius: var(--mx-radius-dialog);
    background: var(--mx-surface);
    color: var(--mx-text);
    box-shadow: var(--mx-dialog-shadow);
  }
  .ui-dialog.wide {
    width: min(calc(100% - var(--mx-space-6)), 900px);
    max-width: 900px;
  }
  .ui-dialog::backdrop {
    background: var(--mx-dialog-backdrop);
    animation: ui-fade-in var(--mx-motion-fast) var(--mx-ease-standard);
  }
  .ui-dialog[open] {
    animation: ui-dialog-in var(--mx-motion-fast) var(--mx-ease-standard);
  }
  .ui-dialog-header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--mx-space-4);
    padding: var(--mx-space-5) var(--mx-space-6);
    border-bottom: var(--mx-dialog-border-width) solid var(--mx-border);
    background: var(--mx-surface);
  }
  .ui-dialog-header h2 {
    margin: 0;
    font-size: var(--mx-dialog-heading-size);
  }
  .ui-dialog-header p {
    margin: var(--mx-space-2) 0 0;
    color: var(--mx-muted);
    font-size: var(--mx-dialog-description-size);
  }
  .ui-dialog-close {
    display: grid;
    width: var(--mx-target-size);
    min-width: var(--mx-target-size);
    height: var(--mx-target-size);
    min-height: var(--mx-target-size);
    flex: 0 0 var(--mx-target-size);
    place-items: center;
    border: var(--mx-dialog-border-width) solid var(--mx-border);
    border-radius: var(--mx-radius-control);
    background: var(--mx-surface-muted);
    color: var(--mx-text);
    font-size: var(--mx-dialog-close-glyph-size);
    line-height: 1;
    cursor: pointer;
  }
  .ui-dialog-content {
    padding: var(--mx-space-5) var(--mx-space-6);
  }
  @keyframes ui-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }
  @keyframes ui-dialog-in {
    from { opacity: 0; transform: translateY(var(--mx-dialog-entry-offset)) scale(var(--mx-dialog-entry-scale)); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @media (max-width: 600px) {
    .ui-dialog {
      width: calc(100% - var(--mx-space-4));
      max-height: 96dvh;
      border-radius: var(--mx-radius-card);
    }
    .ui-dialog-header,
    .ui-dialog-content {
      padding: var(--mx-space-4);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .ui-dialog::backdrop,
    .ui-dialog[open] {
      animation: none;
    }
  }
</style>