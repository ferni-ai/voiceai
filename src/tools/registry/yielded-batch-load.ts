import { setImmediate as yieldEventLoop } from 'node:timers/promises';

const DEFAULT_BATCH_SIZE = 3;

/**
 * Run async work items in small event-loop-yielding batches so cold-loading 12-30 domains
 * mid-call does not block the 20 ms WebRTC audio pump for 350-450 ms in a single tick.
 */
export async function runYieldedBatches<T, R>(
  items: readonly T[],
  fn: (item: T) => Promise<R>,
  batchSize = DEFAULT_BATCH_SIZE
): Promise<Array<PromiseSettledResult<R>>> {
  const results: Array<PromiseSettledResult<R>> = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    // eslint-disable-next-line no-await-in-loop -- intentional event-loop yield between batches
    const batchResults = await Promise.allSettled(batch.map(fn));
    results.push(...batchResults);
    if (i + batchSize < items.length) {
      // eslint-disable-next-line no-await-in-loop -- yield to audio/VAD timers
      await yieldEventLoop();
    }
  }
  return results;
}
