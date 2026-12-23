import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { GracefulTracker, runWithCleanup } from "../index.mjs";

test("size counts the operations still running", async () => {
  const tracker = new GracefulTracker();
  assert.equal(tracker.size, 0);

  const pending = tracker.track(sleep(20));
  assert.equal(tracker.size, 1);

  await pending;
  await tracker.waitIdle();
  assert.equal(tracker.size, 0);
});

test("track returns the same promise", async () => {
  const tracker = new GracefulTracker();
  const promise = sleep(1);
  assert.equal(tracker.track(promise), promise);
  await promise;
});

test("track rejects anything that is not a promise", () => {
  const tracker = new GracefulTracker();
  assert.throws(() => tracker.track(42), TypeError);
  assert.throws(() => tracker.track(undefined), TypeError);
  assert.throws(() => tracker.track({}), TypeError);
});

test("waitAll resolves immediately when nothing is tracked", async () => {
  const tracker = new GracefulTracker();
  const started = Date.now();
  await tracker.waitAll();
  assert.ok(Date.now() - started < 50);
});

test("waitAll waits for the tracked promise to settle", async () => {
  const tracker = new GracefulTracker();
  let done = false;
  tracker.track(sleep(40).then(() => { done = true; }));

  await tracker.waitAll();
  assert.equal(done, true);
});

test("waitAll also waits for work tracked while it is waiting", async () => {
  const tracker = new GracefulTracker();
  let secondDone = false;

  tracker.track(
    sleep(10).then(() => {
      tracker.track(sleep(20).then(() => { secondDone = true; }));
    }),
  );

  await tracker.waitAll();
  assert.equal(secondDone, true);
});

test("waitAll does not reject when a tracked task rejects", async () => {
  const tracker = new GracefulTracker();
  const failing = Promise.reject(new Error("boom"));
  // The caller keeps the rejection; tracking must not turn it into an unhandled one.
  failing.catch(() => {});
  tracker.track(failing);

  await assert.doesNotReject(() => tracker.waitAll());
});

test("waitIdle resolves when the last task settles", async () => {
  const tracker = new GracefulTracker();
  let idle = false;

  tracker.track(sleep(20));
  const waiting = tracker.waitIdle().then(() => { idle = true; });
  assert.equal(idle, false);
  await waiting;
  assert.equal(idle, true);
});

test("drain returns true when the work finishes in time", async () => {
  const tracker = new GracefulTracker();
  tracker.track(sleep(10));
  assert.equal(await tracker.drain({ timeoutMs: 500 }), true);
});

test("drain returns false when the timeout hits first", async () => {
  const tracker = new GracefulTracker();
  tracker.track(sleep(200));
  assert.equal(await tracker.drain({ timeoutMs: 20 }), false);
  await tracker.waitAll();
});

test("drain rejects a negative timeout", async () => {
  const tracker = new GracefulTracker();
  await assert.rejects(() => tracker.drain({ timeoutMs: -1 }), RangeError);
});

test("runWithCleanup returns the task result", async () => {
  const result = await runWithCleanup(async () => 42);
  assert.equal(result, 42);
});

test("runWithCleanup waits for tracked work before resolving", async () => {
  let finished = false;
  const result = await runWithCleanup(async (tracker) => {
    tracker.track(sleep(30).then(() => { finished = true; }));
    return "done";
  });
  assert.equal(result, "done");
  assert.equal(finished, true);
});

test("runWithCleanup still waits for tracked work when the task throws", async () => {
  let cleaned = false;
  await assert.rejects(
    () => runWithCleanup(async (tracker) => {
      tracker.track(sleep(20).then(() => { cleaned = true; }));
      throw new Error("task failed");
    }),
    /task failed/,
  );
  assert.equal(cleaned, true);
});

test("runWithCleanup rejects a non-function argument", async () => {
  await assert.rejects(() => runWithCleanup(42), TypeError);
});
