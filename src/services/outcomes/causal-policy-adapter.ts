/**
 * Closed-Loop Causal Outcome Policy Synthesizer (`CAUSAL_OUTCOME_POLICY`).
 *
 * Transforms zero-PII 30/90/365-day `StoredOutcomeEntry` records into a
 * bounded, anti-sycophantic coaching & candor policy using Empirical-Bayes
 * shrinkage (`w = n / (n + k)`) so sparse observations never overfit or swing
 * Ferni into hollow praise or harshness.
 *
 * @module services/outcomes/causal-policy-adapter
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import type { OutcomeDomain, StoredOutcomeEntry } from './outcome-validator.js';

const SHRINKAGE_PRIOR_K = 3;
const MOMENTUM_THRESHOLD = 0.08;
const FRICTION_THRESHOLD = -0.08;
const BASE_CANDOR = 0.6;
const MIN_CANDOR_FLOOR = 0.45; // Anti-sycophancy invariant: never drop below direct-friend honesty
const MAX_CANDOR_CEILING = 0.85;
const MAX_NOTE_CHARS = 280;

interface DomainLiftSummary {
  readonly domain: OutcomeDomain;
  readonly observations: number;
  readonly rawMeanDelta: number;
  readonly shrunkLift: number;
}

interface CausalOutcomePolicy {
  readonly sampleCount: number;
  readonly momentumDomain: OutcomeDomain | null;
  readonly frictionDomain: OutcomeDomain | null;
  readonly candorLevel: number;
  readonly domainLifts: readonly DomainLiftSummary[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Compute Empirical-Bayes shrunk domain lifts and bounded candor calibration
 * from zero-PII life-outcome records.
 */
export function synthesizeCausalOutcomePolicy(
  entries: readonly StoredOutcomeEntry[]
): CausalOutcomePolicy {
  const byDomain = new Map<OutcomeDomain, { sumDelta: number; count: number }>();

  for (const entry of entries) {
    if (!Number.isFinite(entry.delta)) continue;
    const prev = byDomain.get(entry.domain) ?? { sumDelta: 0, count: 0 };
    byDomain.set(entry.domain, { sumDelta: prev.sumDelta + entry.delta, count: prev.count + 1 });
  }

  const domainLifts: DomainLiftSummary[] = [];
  for (const [domain, agg] of byDomain.entries()) {
    const rawMeanDelta = agg.sumDelta / agg.count;
    const shrinkage = agg.count / (agg.count + SHRINKAGE_PRIOR_K);
    domainLifts.push({
      domain,
      observations: agg.count,
      rawMeanDelta: round3(rawMeanDelta),
      shrunkLift: round3(rawMeanDelta * shrinkage),
    });
  }

  domainLifts.sort((a, b) =>
    b.shrunkLift !== a.shrunkLift ? b.shrunkLift - a.shrunkLift : a.domain.localeCompare(b.domain)
  );

  const best = domainLifts[0];
  const worst = domainLifts[domainLifts.length - 1];
  const momentumDomain =
    best !== undefined && best.shrunkLift >= MOMENTUM_THRESHOLD ? best.domain : null;
  const frictionDomain =
    worst !== undefined && worst.shrunkLift <= FRICTION_THRESHOLD ? worst.domain : null;

  // Bounded candor calibration: slight honest directness nudge when friction persists,
  // never dropping below anti-sycophancy floor (0.45) even during high momentum.
  const netLift =
    domainLifts.length > 0
      ? domainLifts.reduce((sum, item) => sum + item.shrunkLift, 0) / domainLifts.length
      : 0;
  const candorLevel = round3(
    clamp(BASE_CANDOR - netLift * 0.2, MIN_CANDOR_FLOOR, MAX_CANDOR_CEILING)
  );

  return {
    sampleCount: entries.length,
    momentumDomain,
    frictionDomain,
    candorLevel,
    domainLifts,
  };
}

/**
 * Build a compact zero-PII coaching guidance line behind `CAUSAL_OUTCOME_POLICY`.
 * Returns `null` when the flag is off or no shrunk domain signal exceeds threshold.
 */
export function buildCausalOutcomeBriefingNote(
  entries: readonly StoredOutcomeEntry[],
  env: Env = process.env
): string | null {
  if (!flagOn('CAUSAL_OUTCOME_POLICY', env) || entries.length === 0) return null;
  const policy = synthesizeCausalOutcomePolicy(entries);
  if (!policy.momentumDomain && !policy.frictionDomain) return null;

  const parts: string[] = [];
  if (policy.momentumDomain) {
    parts.push(`reinforce real progress in ${policy.momentumDomain} without flattery`);
  }
  if (policy.frictionDomain) {
    parts.push(`offer direct, concrete next-step candor on ${policy.frictionDomain}`);
  }
  const raw = `[OUTCOME POLICY candor=${policy.candorLevel.toFixed(2)}] ${parts.join('; ')}.`;
  return raw.length <= MAX_NOTE_CHARS ? raw : `${raw.slice(0, MAX_NOTE_CHARS - 3)}...`;
}
