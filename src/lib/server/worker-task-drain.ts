// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
export class WorkerTaskDrain {
  private readonly tasks = new Set<Promise<void>>();

  track(task: Promise<unknown>): void {
    let tracked: Promise<void>;
    tracked = task.then(() => undefined, () => undefined).finally(() => {
      this.tasks.delete(tracked);
    });
    this.tasks.add(tracked);
  }

  async drain(): Promise<void> {
    while (this.tasks.size > 0) {
      await Promise.all(this.tasks);
    }
  }
}
