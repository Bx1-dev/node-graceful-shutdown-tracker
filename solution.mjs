import { setTimeout as delay } from 'node:timers/promises';

export class GracefulTracker {
  #activeTasks = new Set();

  track(promise) {
    this.#activeTasks.add(promise);
    promise.finally(() => {
      this.#activeTasks.delete(promise);
    });
  }

  async waitAll() {
    while (this.#activeTasks.size > 0) {
      await Promise.allSettled(Array.from(this.#activeTasks));
    }
  }
}

export async function runWithCleanup(taskFn) {
  const tracker = new GracefulTracker();
  const p = taskFn(tracker);
  tracker.track(p);
  await tracker.waitAll();
  return true;
}