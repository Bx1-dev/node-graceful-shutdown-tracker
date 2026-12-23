/**
 * Track in-flight async work so a process can finish it before shutting down.
 *
 * Context: nodejs/node#54918 reports a deadlock while Node drains its task queue
 * at shutdown. That deadlock lives in V8/Node internals and cannot be fixed from
 * user land. What user land *can* do is keep an explicit list of the promises it
 * still owes work for, and wait for them before exiting. That is this package.
 */

export class GracefulTracker {
  /** @type {Set<Promise<unknown>>} */
  #active = new Set();
  /** @type {Array<() => void>} */
  #idleWaiters = [];

  /** Number of tracked operations still running. */
  get size() {
    return this.#active.size;
  }

  /**
   * Register a promise so `waitAll()` waits for it.
   *
   * Returns the same promise, so `tracker.track(work())` still awaits normally.
   * A rejection is observed here for bookkeeping only: the returned promise keeps
   * its own rejection for the caller.
   *
   * @template T
   * @param {Promise<T>} promise
   * @returns {Promise<T>}
   */
  track(promise) {
    if (!promise || typeof promise.then !== "function") {
      throw new TypeError("track() expects a promise or thenable");
    }
    this.#active.add(promise);
    const settle = () => {
      if (!this.#active.delete(promise)) return;
      if (this.#active.size === 0) {
        const waiters = this.#idleWaiters;
        this.#idleWaiters = [];
        for (const resolve of waiters) resolve();
      }
    };
    promise.then(settle, settle);
    return promise;
  }

  /** Resolves once no tracked operation is running. */
  waitIdle() {
    if (this.#active.size === 0) return Promise.resolve();
    return new Promise((resolve) => this.#idleWaiters.push(resolve));
  }

  /**
   * Wait until every tracked operation settles, including operations started
   * while waiting. Never rejects: a failing task is the caller's own promise.
   *
   * @returns {Promise<void>}
   */
  async waitAll() {
    while (this.#active.size > 0) {
      await Promise.allSettled([...this.#active]);
    }
  }

  /**
   * Wait for the tracked work, bounded by `timeoutMs`.
   *
   * @param {{ timeoutMs?: number }} [options]
   * @returns {Promise<boolean>} true when everything drained, false on timeout
   */
  async drain({ timeoutMs } = {}) {
    if (timeoutMs === undefined) {
      await this.waitAll();
      return true;
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
      throw new RangeError("timeoutMs must be a non-negative number");
    }
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
      // Do not keep the event loop alive for the timer alone.
      timer.unref?.();
    });
    const drained = this.waitAll().then(() => true);
    const ok = await Promise.race([drained, timeout]);
    clearTimeout(timer);
    return ok;
  }
}

/**
 * Run `task(tracker)` and wait for every operation it registered before resolving
 * with the task's own result. Tracked work is still awaited when the task throws.
 *
 * @template T
 * @param {(tracker: GracefulTracker) => T | Promise<T>} task
 * @returns {Promise<T>}
 */
export async function runWithCleanup(task) {
  if (typeof task !== "function") {
    throw new TypeError("runWithCleanup() expects a function");
  }
  const tracker = new GracefulTracker();
  try {
    const result = await task(tracker);
    return result;
  } finally {
    await tracker.waitAll();
  }
}

export default GracefulTracker;
