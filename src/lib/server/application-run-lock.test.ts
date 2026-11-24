import { describe, expect, it } from 'vitest';
import { runWithApplicationMutex } from './application-run-lock.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
}

describe('per-application Auto Apply mutex', () => {
  it('shares an in-flight run for the same application instead of executing twice', async () => {
    const gate = deferred<string>();
    let executions = 0;
    const first = runWithApplicationMutex('application-1', async () => {
      executions += 1;
      return gate.promise;
    });
    const second = runWithApplicationMutex('application-1', async () => {
      executions += 1;
      return 'duplicate';
    });
    expect(first).toBe(second);
    expect(executions).toBe(0);
    await Promise.resolve();
    expect(executions).toBe(1);
    gate.resolve('complete');
    await expect(Promise.all([first, second])).resolves.toEqual(['complete', 'complete']);
  });

  it('allows different applications to run independently', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const run1 = runWithApplicationMutex('application-1', () => first.promise);
    const run2 = runWithApplicationMutex('application-2', () => second.promise);
    expect(run1).not.toBe(run2);
    first.resolve('one');
    second.resolve('two');
    await expect(Promise.all([run1, run2])).resolves.toEqual(['one', 'two']);
  });

  it('releases the mutex after success or failure', async () => {
    await expect(runWithApplicationMutex('application-1', async () => 'first')).resolves.toBe('first');
    await expect(runWithApplicationMutex('application-1', async () => 'second')).resolves.toBe('second');
    await expect(runWithApplicationMutex('application-2', async () => { throw new Error('failed'); })).rejects.toThrow('failed');
    await expect(runWithApplicationMutex('application-2', async () => 'recovered')).resolves.toBe('recovered');
  });
});
