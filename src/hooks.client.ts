import type { HandleClientError } from '@sveltejs/kit/hooks';

export const handleError: HandleClientError = ({ error, kind }) => {
  const exception = error instanceof Error ? error : null;
  const errorStatus = error && typeof error === 'object'
    ? (error as { status?: unknown }).status
    : undefined;
  const status = typeof errorStatus === 'number' && errorStatus >= 400 && errorStatus <= 599
    ? errorStatus
    : kind === 'unknown' ? 500 : 400;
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
        status,
        source: 'sveltekit'
      })
    }).catch(() => undefined);
  }
  return { message: 'Maxer could not load this part of the workspace.' };
};
