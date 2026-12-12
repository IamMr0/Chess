import assert from "node:assert/strict";
import test from "node:test";
import { shareAnalysis } from "../lib/review-jobs.ts";

test("both seats share analysis but one disconnect does not cancel the other's search", async () => {
  const a = new AbortController(), b = new AbortController();
  const progress = [];
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const first = shareAnalysis("room:5", a.signal, () => progress.push("a"), async (signal, notify) => {
    started.resolve({ signal, notify });
    return pending.promise;
  });
  const second = shareAnalysis("room:5", b.signal, () => progress.push("b"), () => assert.fail("duplicate engine"));
  const { signal, notify } = await started.promise;
  notify(1, 2);
  a.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(signal.aborted, false);
  notify(2, 2);
  const moves = [{ ply: 1 }];
  pending.resolve(moves);
  assert.deepEqual(await second, moves);
  assert.deepEqual(progress, ["a", "b", "b"]);
});

test("last disconnect stops a job and failed or superseded jobs can be retried", async () => {
  const a = new AbortController(), b = new AbortController();
  const started = Promise.withResolvers();
  const noop = () => {};
  const first = shareAnalysis("room:6", a.signal, noop, async (signal) => {
    started.resolve(signal);
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  });
  const signal = await started.promise;
  assert.deepEqual(await shareAnalysis("room:7", b.signal, noop, async () => ["later"]), ["later"]);
  a.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(signal.aborted, true);
  await assert.rejects(shareAnalysis("room:6", b.signal, noop, async () => { throw new Error("failed"); }), /failed/);
  assert.deepEqual(await shareAnalysis("room:6", b.signal, noop, async () => ["retry"]), ["retry"]);
});
