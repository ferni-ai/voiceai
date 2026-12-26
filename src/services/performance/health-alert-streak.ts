/**
 * HEALTH_ALERT_STREAK: a provider is reported down only after this many failed health
 * checks in a row, not on one. The Cartesia probe (GET /voices, 5 s abort, a cold
 * connection each minute) stalled alone 15 times in a week while live TTS, on its own warm
 * WebSocket, was fine, and each single miss raised "Critical Services Down". At one check a
 * minute, three in a row is a real outage of at least two minutes.
 *
 * @module services/performance/health-alert-streak
 */
import { flagOn, type Env } from '../../config/env-flag.js';

/** Failed checks in a row before an alert; the same count health-monitors.ts keeps. */
const STREAK = 3;
/** Each checked service's failed checks in a row, for the process (one orchestrator). */
const STREAKS = new Map<string, number>();

/**
 * The unhealthy services to alert on this check: all of them while HEALTH_ALERT_STREAK is
 * off (as before), only those down STREAK checks in a row while it is on. A pass resets a
 * service's count; counts are kept either way, so turning the flag on starts from true ones.
 */
export function servicesToAlert(
  checked: readonly string[],
  unhealthy: readonly string[],
  env: Env = process.env,
  streaks: Map<string, number> = STREAKS
): string[] {
  const down = new Set(unhealthy);
  for (const service of new Set([...checked, ...unhealthy])) {
    streaks.set(service, down.has(service) ? (streaks.get(service) ?? 0) + 1 : 0);
  }
  if (!flagOn('HEALTH_ALERT_STREAK', env)) return [...unhealthy];
  return unhealthy.filter((s) => (streaks.get(s) ?? 0) >= STREAK);
}
