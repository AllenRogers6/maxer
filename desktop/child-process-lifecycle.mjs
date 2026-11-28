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
      resolve();
    };
    const onExit = () => finish();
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
    if (child.exitCode !== null) finish();
  })));
}
