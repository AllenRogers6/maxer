const activeRuns = new Map<string, Promise<unknown>>();

export function runWithApplicationMutex<T>(applicationId: string, operation: () => Promise<T>): Promise<T> {
  const current = activeRuns.get(applicationId);
  if (current) return current as Promise<T>;

  const pending = Promise.resolve().then(operation);
  activeRuns.set(applicationId, pending);
  const release = () => {
    if (activeRuns.get(applicationId) === pending) activeRuns.delete(applicationId);
  };
  void pending.then(release, release);
  return pending;
}
