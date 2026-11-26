import { dev } from '$app/environment';
import type { HandleClientError } from '@sveltejs/kit/hooks';

export const handleError: HandleClientError = ({ error, kind }) => {
  if (dev) console.error('[Maxer client exception]', kind, error);
  const exception = error instanceof Error ? error : null;
  const details = error && typeof error === 'object'
    ? error as { name?: unknown; message?: unknown; stack?: unknown; status?: unknown }
    : null;
  const status = typeof details?.status === 'number' && Number.isInteger(details.status) &&
    details.status >= 400 && details.status <= 599
    ? details.status
    : null;
  void fetch('/api/diagnostics/client', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      event: 'client.load.error',
      name: exception?.name ?? (typeof details?.name === 'string' ? details.name : 'ClientNavigationError'),
      message: exception?.message ?? (typeof details?.message === 'string' ? details.message : 'Client-side navigation failed.'),
      stack: exception?.stack ?? (typeof details?.stack === 'string' ? details.stack : ''),
      source: 'sveltekit',
      kind,
      ...(status !== null ? { status } : {})
    })
  }).catch(() => undefined);
  return { message: 'Maxer could not complete this navigation.' };
};
