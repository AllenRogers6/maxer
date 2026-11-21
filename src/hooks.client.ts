import type { HandleClientError } from '@sveltejs/kit';

export const handleError: HandleClientError = ({ error, message, status }) => {
  const exception = error instanceof Error ? error : null;
  void fetch('/api/diagnostics/client', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      event: 'client.load.error',
      name: exception?.name ?? 'ClientNavigationError',
      message: exception?.message ?? message,
      stack: exception?.stack ?? '',
      source: 'sveltekit',
      status,
      kind: 'app'
    })
  }).catch(() => undefined);
  return { message: 'Maxer could not complete this navigation.' };
};
