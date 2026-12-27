/**
 * HEALTH_ALERT_STREAK: a provider is reported down only after three failed health checks in
 * a row, not on one. The Cartesia probe (GET /voices, 5 s abort, a cold connection each
 * minute) stalled alone 15 times in a week while live TTS, on its own warm WebSocket, was
 * fine, and each single miss raised "Critical Services Down". At one check a minute, three
 * in a row is a real outage of at least two minutes.
 *
 * The count is health-monitors.ts's own consecutive-failure counter, kept per service and
 * per caller: while the flag is on the orchestrator checks under its own source name, so the
 * monitor's 15 s and 30 s polls never move its streak. No second counter lives here.
 *
 * @module services/performance/health-alert-streak
 */
import { flagOn, type Env } from '../../config/env-flag.js';

/** Failed checks in a row before an alert: health-monitors.ts's ALERT_THRESHOLD. */
const STREAK = 3;
/** The caller name the orchestrator's one-minute checks are counted under. */
const ORCHESTRATOR_SOURCE = 'ops-orchestrator';

/** The part of health-monitors.ts read here: one service's failed checks in a row, per source. */
interface FailureCounter {
  getConsecutiveFailures: (service: string, source?: string) => number;
}

/** The source the orchestrator checks as: its own while the flag is on, the shared count (as before) while off. */
export function healthSource(env: Env = process.env): string | undefined {
  return flagOn('HEALTH_ALERT_STREAK', env) ? ORCHESTRATOR_SOURCE : undefined;
}

/**
 * The unhealthy services to alert on this check: all of them while HEALTH_ALERT_STREAK is
 * off (as before), only those the orchestrator saw fail STREAK checks in a row while on.
 */
export function servicesToAlert(
  unhealthy: readonly string[],
  counter: FailureCounter,
  env: Env = process.env
): string[] {
  const source = healthSource(env);
  if (source === undefined) return [...unhealthy];
  return unhealthy.filter((s) => counter.getConsecutiveFailures(s, source) >= STREAK);
}
