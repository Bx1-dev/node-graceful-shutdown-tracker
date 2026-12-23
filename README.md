# node-graceful-shutdown-tracker

[![npm](https://img.shields.io/npm/v/node-graceful-shutdown-tracker.svg)](https://www.npmjs.com/package/node-graceful-shutdown-tracker)

Track in-flight async work so a process can finish it before shutting down.

## Why

[nodejs/node#54918](https://github.com/nodejs/node/issues/54918) reports a deadlock
while Node drains its task queue at shutdown (open, `confirmed-bug`, v8 engine
label). That deadlock lives in V8/Node internals and cannot be fixed from user
land. What user land *can* do is keep an explicit list of the promises it still
owes work for, and wait for them — or give up after a bounded delay — before
exiting. This package is that list.

It does not claim to fix #54918. It gives you the bookkeeping to avoid adding a
shutdown hang of your own.

## Usage

```js
import { GracefulTracker, runWithCleanup } from "node-graceful-shutdown-tracker";

const tracker = new GracefulTracker();

process.on("SIGTERM", async () => {
  const drained = await tracker.drain({ timeoutMs: 5000 });
  process.exitCode = drained ? 0 : 1;
  process.exit();
});

// register work as it starts
tracker.track(sendEmail());
```

Or wrap a whole handler:

```js
const result = await runWithCleanup(async (tracker) => {
  tracker.track(writeAuditLog());
  return computeAnswer();
});
// resolves after both the answer and the audit log have finished
```

## API

### `new GracefulTracker()`

| Member | Description |
| --- | --- |
| `size` | Number of tracked operations still running. |
| `track(promise)` | Register a promise. Returns the same promise, so `tracker.track(work())` still awaits. Throws `TypeError` for a non-thenable. |
| `waitIdle()` | Resolves once no tracked operation is running. |
| `waitAll()` | Waits until every tracked operation settles, including operations started while waiting. Never rejects: a failing task keeps its own rejection for its caller. |
| `drain({ timeoutMs })` | Waits for `waitAll()` bounded by `timeoutMs`. Resolves `true` when everything drained, `false` on timeout. Without `timeoutMs` it just awaits `waitAll()`. |

### `runWithCleanup(task)`

Runs `task(tracker)` and waits for every registered operation before resolving
with the task's own result. Tracked work is still awaited when the task throws,
and the task's error is then rethrown.

## Tests

```bash
npm test   # node --test
```

15 tests: counting, `waitAll` with work added while waiting, a rejecting task not
turning into an unhandled rejection, the `drain` timeout path, and error
propagation from `runWithCleanup`.

CI runs the suite on Node 20, 22 and 24.

## Compatibility

Node.js >= 20.

## License

MIT
