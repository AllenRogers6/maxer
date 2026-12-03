import { describe, expect, it } from 'vitest';
import { WorkerTaskDrain } from './worker-task-drain.js';

describe('worker background task drain', () => {
  it('waits for in-flight work and for work registered while draining', async () => {
    const drain = new WorkerTaskDrain();
    let finishFirst!: () => void;
    let finishSecond!: () => void;
    let secondStarted!: () => void;
    const secondStartedPromise = new Promise<void>((resolve) => { secondStarted = resolve; });
    const second = new Promise<void>((resolve) => { finishSecond = resolve; });
    const first = new Promise<void>((resolve) => { finishFirst = resolve; });

    drain.track(first.then(() => {
      drain.track(second);
      secondStarted();
      return undefined;
    }));

    let completed = false;
    const draining = drain.drain().then(() => { completed = true; return undefined; });
    finishFirst();
    await secondStartedPromise;
    await Promise.resolve();
    expect(completed).toBe(false);

    finishSecond();
    await draining;
    expect(completed).toBe(true);
    await drain.drain();
  });

  it('continues draining when a tracked task rejects', async () => {
    const drain = new WorkerTaskDrain();
    drain.track(Promise.reject(new Error('synthetic background task failure')));
    await expect(drain.drain()).resolves.toBeUndefined();
  });
});
