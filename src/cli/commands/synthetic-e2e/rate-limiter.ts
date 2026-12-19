/**
 * Rate limiter for Synthetic E2E API calls.
 *
 * @module cli/commands/synthetic-e2e/rate-limiter
 */

export const MIN_DELAY_MS = 7000; // Rate limit: ~8 req/min (conservative for quota)

let lastCallTime = 0;

export async function sleepMs(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function rateLimit(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastCallTime;
  if (elapsed < MIN_DELAY_MS) {
    await sleepMs(MIN_DELAY_MS - elapsed);
  }
  const updated = Date.now();
  lastCallTime = updated;
}
