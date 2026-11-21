import type { HandleClientError } from '@sveltejs/kit/hooks';

export const handleError: HandleClientError = ({ error, status }) => {
  const exception = error instanceof Error ? error : null;
  if (typeof window !== 'undefined') {
    void fetch('/api/diagnostics/client', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        event: 'client.load.error',
        name: exception?.name ?? 'ClientLoadError',
        message: exception?.message ?? 'A client-side route or data load failed.',
        stack: exception?.stack ?? '',
        status
      })
    }).catch(() => undefined);
  }
  return { message: 'Maxer could not load this part of the workspace.' };
};
