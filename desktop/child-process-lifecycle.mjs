// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
export async function stopChildProcesses(children, { gracePeriodMs = 12_000 } = {}) {
  const running = [...new Set(children.filter((child) => child && child.exitCode === null))];
  for (const child of running) {
    try {
      child.kill('SIGTERM');
    } catch {
      // Continue waiting so the forced-stop fallback is still attempted.
    }
  }

  await Promise.all(running.map((child) => new Promise((resolve) => {
    if (child.exitCode !== null) {
      resolve();
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(forceStop);
      child.removeListener('exit', onExit);
      child.removeListener('close', onClose);
      child.removeListener('error', onError);
      resolve();
    };
    const onExit = () => finish();
    const onClose = () => finish();
    const onError = () => finish();
    const forceStop = setTimeout(() => {
      if (child.exitCode === null) {
        try {
          child.kill('SIGKILL');
        } catch {
          // The parent process must still finish its shutdown path.
        }
      }
      finish();
    }, Math.max(0, gracePeriodMs));
    forceStop.unref?.();
    child.once('exit', onExit);
    child.once('close', onClose);
    child.once('error', onError);
    if (child.exitCode !== null) finish();
  })));
}

export async function waitForHttpServer(url, child, {
  fetchImpl = globalThis.fetch,
  timeoutMs = 30_000,
  requestTimeoutMs = 1_200,
  pollIntervalMs = 250,
  shouldStop = () => false
} = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError;

  while (Date.now() < deadline) {
    if (shouldStop()) throw new Error('Maxer is shutting down.');
    if (child?.exitCode !== null && child?.exitCode !== undefined) {
      throw new Error(`Maxer server exited with code ${child.exitCode}.`);
    }

    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(requestTimeoutMs) });
      if (response.status < 500) {
        await response.body?.cancel().catch(() => undefined);
        return;
      }
      lastError = new Error('HTTP ' + response.status);
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      lastError = error;
    }

    if (shouldStop()) throw new Error('Maxer is shutting down.');
    if (child?.exitCode !== null && child?.exitCode !== undefined) {
      throw new Error(`Maxer server exited with code ${child.exitCode}.`);
    }
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, pollIntervalMs)));
  }

  const detail = lastError instanceof Error ? ' Last error: ' + lastError.message : '';
  throw new Error(`Maxer server did not become ready within ${timeoutMs} milliseconds.${detail}`);
}
