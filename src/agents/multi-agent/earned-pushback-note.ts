/**
 * Earned Pushback & Calibrated Honesty Note (`EARNED_PUSHBACK_COACHING`, off by default).
 *
 * Detects persistent self-commitment slips (>=2 overdue promises or any promise overdue
 * >=72 hours) and runs them through `computeAgencyGuardrail` so Ferni can warmly surface
 * avoided follow-through without sycophancy, lecturing, or dependency-inducing directives.
 *
 * Pure stateless computation: zero new per-user store (privacy/erasure inherits upstream
 * commitment & briefing guards) and zero crisis-module imports.
 *
 * @module agents/multi-agent/earned-pushback-note
 */

import { flagOn, type Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { computeAgencyGuardrail } from '../../services/sentient-calibration/agency-guardrail.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import type { HumanAgencySignals } from '../../services/mccl-agency/index.js';
import type { TrackedCommitment } from './commitment-verifier.js';

const PERSISTENT_OVERDUE_MS = 72 * 60 * 60 * 1000;
const MIN_REPEATED_OVERDUE = 2;

export function earnedPushbackCoachingOn(env: Env = process.env): boolean {
  return flagOn('EARNED_PUSHBACK_COACHING', env);
}

/**
 * Build a one-sentence calibrated honesty developer note when the caller has persistent
 * overdue self-commitments. Returns `null` when flag is off or nothing merits pushback.
 */
export function buildEarnedPushbackNote(params: {
  readonly commitments: readonly TrackedCommitment[];
  readonly nowMs: number;
  readonly env?: Env;
  readonly agencySignalsOverride?: HumanAgencySignals;
}): string | null {
  const env = params.env ?? process.env;
  if (!earnedPushbackCoachingOn(env)) return null;

  const overdueSelf = params.commitments
    .filter((c) => c.owner === 'self' && c.status === 'overdue')
    .sort((a, b) => a.dueAtMs - b.dueAtMs);

  const [oldest] = overdueSelf;
  if (!oldest) return null;
  const overdueMs = Math.max(0, params.nowMs - oldest.dueAtMs);
  if (overdueSelf.length < MIN_REPEATED_OVERDUE && overdueMs < PERSISTENT_OVERDUE_MS) {
    return null;
  }

  const overdueDays = Math.max(1, Math.floor(overdueMs / (24 * 60 * 60 * 1000)));
  const summary = oldest.summary.trim().slice(0, 70);
  const { agencyGuardrail } = computeAgencyGuardrail({
    predictions: [],
    outcomes: [],
    positiveSampleCount: 0,
    totalSampleCount: overdueSelf.length,
    overconfidenceClamped: false,
    agencySignalsOverride: params.agencySignalsOverride,
  });

  const countLabel =
    overdueSelf.length === 1
      ? `1 overdue promise (${overdueDays}d: "${summary}")`
      : `${overdueSelf.length} overdue promises (oldest ${overdueDays}d: "${summary}")`;

  if (agencyGuardrail.autonomyGuardrailActive || agencyGuardrail.maxDirectiveness < 0.5) {
    return `Earned honesty (autonomy-first, ${countLabel}): if it fits naturally, ask one brief open question about what feels in the way, never give directives, and yield immediately if something heavier comes up.`;
  }

  return `Earned honesty (${countLabel}): if it fits naturally, warmly name the repeated slip and ask what part feels hardest; avoid flattering avoidance, never lecture, and yield immediately if something heavier comes up.`;
}
