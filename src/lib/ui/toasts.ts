export type ToastTone = 'neutral' | 'success' | 'warning' | 'error';

export interface ToastOptions {
  tone?: ToastTone;
  actionLabel?: string;
  durationMs?: number;
  onAction?: () => void | Promise<void>;
}

export interface ToastMessage extends ToastOptions {
  id: string;
  message: string;
}

let nextToastId = 0;

export function showToast(message: string, options: ToastOptions = {}): void {
  if (typeof window === 'undefined' || !message.trim()) return;
  const toast: ToastMessage = {
    id: 'toast-' + Date.now().toString(36) + '-' + (++nextToastId).toString(36),
    message: message.trim().slice(0, 500),
    tone: options.tone ?? 'neutral',
    actionLabel: options.actionLabel?.trim().slice(0, 32) || undefined,
    durationMs: options.durationMs,
    onAction: options.onAction
  };
  window.dispatchEvent(new CustomEvent<ToastMessage>('maxer-toast', { detail: toast }));
}
