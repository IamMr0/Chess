import type { ReviewMove } from "./review-types.ts";

type Progress = (done: number, total: number) => void;
type Analyze = (signal: AbortSignal, progress: Progress) => Promise<ReviewMove[]>;
type Job = {
  controller: AbortController;
  listeners: Set<Progress>;
  result: Promise<ReviewMove[]>;
};

const jobs = new Map<string, Job>();

// Simultaneous reviews of the same version share the Stockfish search only.
// Each authorized player receives their own seat and coaching plan separately.
export async function shareAnalysis(key: string, signal: AbortSignal, progress: Progress, analyze: Analyze) {
  signal.throwIfAborted();
  let job = jobs.get(key);
  if (!job) {
    const controller = new AbortController();
    const listeners = new Set<Progress>();
    const result = Promise.resolve().then(() => analyze(controller.signal, (done, total) => {
      for (const notify of listeners) notify(done, total);
    }));
    job = { controller, listeners, result };
    jobs.set(key, job);
  }
  const current = job;
  const notify: Progress = (done, total) => progress(done, total);
  current.listeners.add(notify);
  function leave() {
    if (!current.listeners.delete(notify) || current.listeners.size) return;
    jobs.delete(key);
    if (signal.aborted) current.controller.abort(signal.reason);
  }
  const interrupted = Promise.withResolvers<never>();
  function onAbort() {
    leave();
    interrupted.reject(signal.reason);
  }
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([current.result, interrupted.promise]);
  } finally {
    signal.removeEventListener("abort", onAbort);
    leave();
  }
}
