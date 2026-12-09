/**
 * Feature-flag readers for PR 5.3 Predictive Forward Model & Proactive Dispatch Gate.
 *
 * Pure L3 module: zero Firestore or vendor SDK imports.
 * Both flags default to `'off'`; flag-off is a strict zero-read/zero-write no-op.
 *
 * @module intelligence/prediction/flags
 */

import { flagOn } from '../../config/env-flag.js';

type FlagEnv = Record<string, string | undefined>;

/** True when Moment Radar, R2 cue waker, and closed-loop outcome calibration are enabled. */
export function isPredictiveCompanionEnabled(env: FlagEnv = process.env): boolean {
  return flagOn('PREDICTIVE_COMPANION', env);
}

/** True when proactive channels route through the unified fail-closed ProactiveDispatchGate. */
export function isProactiveDispatchGateEnabled(env: FlagEnv = process.env): boolean {
  return flagOn('PROACTIVE_DISPATCH_GATE', env);
}
