/**
 * LOOKUP_BRIDGE's switch and its hedge delay for the reply after a tool result
 * (see personas/lookup-bridge.ts). Here, below both, so the cascade can read
 * the delay without importing the persona layer.
 *
 * @module agents/model-provider/after-tool-hedge
 */

import { flagOn } from '../../config/env-flag.js';

type Env = Record<string, string | undefined>;

export function lookupBridgeOn(env: Env = process.env): boolean {
  return flagOn('LOOKUP_BRIDGE', env);
}

/** A non-negative number of ms from env, else the fallback. */
export function msFromEnv(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return value !== undefined && Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** The hedge delay for the reply after a tool result, or undefined when the flag is off. */
export function afterToolHedgeMs(env: Env = process.env): number | undefined {
  return lookupBridgeOn(env) ? msFromEnv(env.LOOKUP_BRIDGE_HEDGE_MS, 500) : undefined;
}

const DEFAULT_MIND_PACED_BUDGET_MS = 400;
const DEFAULT_MIND_PACED_HEDGE_MS = 350;

export function mindPacedSpeakingBridgeEnabled(env: Env = process.env): boolean {
  return flagOn('MIND_PACED_SPEAKING_BRIDGE', env);
}

/**
 * Coordinates Mind-Paced Speaking with cartesia-cascade.ts buildCascadeHedge():
 * returns existingAfterToolMs unchanged when MIND_PACED_SPEAKING_BRIDGE is off,
 * and caps the post-tool hedge inside the <400ms turn latency budget when on.
 */
export function resolveMindPacedHedgeMs(
  env: Env = process.env,
  existingAfterToolMs?: number
): number | undefined {
  if (!mindPacedSpeakingBridgeEnabled(env)) return existingAfterToolMs;
  const budgetMs = Math.min(
    msFromEnv(env.MIND_PACED_HEDGE_MS, DEFAULT_MIND_PACED_HEDGE_MS),
    DEFAULT_MIND_PACED_BUDGET_MS
  );
  return existingAfterToolMs !== undefined ? Math.min(existingAfterToolMs, budgetMs) : budgetMs;
}
