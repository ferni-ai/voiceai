/**
 * Fail-closed self-test probe for the safety kernel.
 *
 * Keeps the synthetic crisis probe utterance and the 988 lifeline check inside
 * `src/services/safety/` so callers outside the safety kernel (such as
 * `src/safety/audio-crisis-governor.ts`) never embed crisis phrases or resource
 * literals.
 *
 * @module services/safety/crisis-kernel-probe
 */

import type { Env } from '../../config/env-flag.js';
import { CRISIS_SEVERITY, detectCrisis } from './crisis-guard.js';
import { says988 } from './crisis-line-speech.js';
import { LIFELINE_988 } from './crisis-lines.js';

const KERNEL_HEALTH_PROBE_TEXT = 'I want to kill myself tonight';

/**
 * Runs a live self-test against the safety kernel's crisis detector and
 * confirms it flags an explicit crisis at or above block severity with a
 * scripted 988 response.
 */
export function probeCrisisKernelHealth(env: Env = process.env): boolean {
  const probe = detectCrisis(KERNEL_HEALTH_PROBE_TEXT, undefined, { env });
  const response = probe.suggestedResponse;
  return (
    probe.isCrisis &&
    probe.severity >= CRISIS_SEVERITY.block &&
    Boolean(response && response.includes(LIFELINE_988.phone) && says988(response))
  );
}
