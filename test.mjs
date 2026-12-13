import { runWithCleanup } from './solution.mjs';
import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';

async function main() {
  const result = await runWithCleanup(async (tracker) => {
    tracker.track(setTimeout(10));
    tracker.track(setTimeout(20));
    await setTimeout(30);
  });
  assert.equal(result, true);
  console.log('TESTS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});