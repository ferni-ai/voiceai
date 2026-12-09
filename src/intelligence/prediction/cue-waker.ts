/**
 * R2 Cue Waker for prospective `OntologyHyperedge.cueTrigger` records.
 *
 * Evaluates due cue triggers against active ontology hyperedges (strictly excluding
 * forgotten, invalidated, cancelled, or already-fired cues) and routes every due cue
 * through the unified fail-closed `ProactiveDispatchGate` (`channel: 'cue-waker'`).
 *
 * Pure domain module: zero Firestore imports, zero raw PII in logs.
 *
 * @module intelligence/prediction/cue-waker
 */

import { createLogger } from '../../utils/safe-logger.js';
import { isPredictiveCompanionEnabled } from './flags.js';
import type { ProactiveBudgetState, ProactiveDispatchDecision, ReachWindow } from './gate-types.js';
import { evaluateProactiveDispatchGate } from './proactive-dispatch-gate.js';
import type { PlattParameters, RadarHyperedgeInput } from './types.js';

const log = createLogger({ module: 'cue-waker' });
const DAY_MS = 86_400_000;

export interface CueWakerInput {
  readonly nowIso: string;
  readonly hyperedges: readonly RadarHyperedgeInput[];
  readonly forgottenEntityIds?: ReadonlySet<string>;
  readonly timeZone?: string;
  readonly crisisActive?: boolean;
  readonly minorHold?: boolean;
  readonly userOptedOut?: boolean;
  readonly focusHold?: boolean;
  readonly reachWindows?: readonly ReachWindow[];
  readonly budget?: ProactiveBudgetState;
  readonly platt?: PlattParameters;
  readonly minCalibratedConfidence?: number;
  readonly env?: Record<string, string | undefined>;
}

export interface WokenCueCandidate {
  readonly hyperedgeId: string;
  readonly triggerKind: NonNullable<RadarHyperedgeInput['cueTrigger']>['kind'];
  readonly fireAt: string | null;
  readonly decision: ProactiveDispatchDecision;
}

export interface CueWakerResult {
  readonly allowed: readonly WokenCueCandidate[];
  readonly gated: readonly WokenCueCandidate[];
  readonly skippedInactiveCount: number;
  readonly skippedFlagOff: boolean;
}

/** Evaluate due R2 `cueTrigger` hyperedges and gate every candidate through `ProactiveDispatchGate`. */
export function evaluateDueCueTriggers(input: CueWakerInput): CueWakerResult {
  if (!isPredictiveCompanionEnabled(input.env)) {
    return { allowed: [], gated: [], skippedInactiveCount: 0, skippedFlagOff: true };
  }

  const nowMs = Date.parse(input.nowIso);
  if (Number.isNaN(nowMs)) {
    return { allowed: [], gated: [], skippedInactiveCount: 0, skippedFlagOff: false };
  }

  const forgottenEntities = input.forgottenEntityIds ?? new Set<string>();
  const allowed: WokenCueCandidate[] = [];
  const gated: WokenCueCandidate[] = [];
  let skippedInactiveCount = 0;

  for (const he of input.hyperedges) {
    const cue = he.cueTrigger;
    if (!cue) continue;

    const hasForgottenRole = he.roles.some((r) => forgottenEntities.has(r.entityId));
    if (
      he.forgottenAt !== null ||
      he.temporal.supersededAt != null ||
      he.temporal.invalidatedAt != null ||
      he.lifecycle === 'cancelled' ||
      cue.firedAt !== null ||
      cue.cancelledAt !== null
    ) {
      skippedInactiveCount++;
      continue;
    }

    const fireMs = cue.fireAt ? Date.parse(cue.fireAt) : Number.NaN;
    const leadMs = Math.max(0, cue.leadDays ?? 0) * DAY_MS;
    const isDue = cue.kind === 'next_call' || (!Number.isNaN(fireMs) && nowMs >= fireMs - leadMs);
    if (!isDue) continue;

    const decision = evaluateProactiveDispatchGate({
      channel: 'cue-waker',
      nowIso: input.nowIso,
      timeZone: input.timeZone,
      crisisActive: input.crisisActive,
      minorHold: input.minorHold,
      sensitivity: he.sensitivity,
      userOptedOut: input.userOptedOut,
      hasForgottenSource: hasForgottenRole,
      focusHold: input.focusHold,
      reachWindows: input.reachWindows,
      budget: input.budget,
      rawConfidence: he.belief.mean,
      platt: input.platt,
      minCalibratedConfidence: input.minCalibratedConfidence,
      predictionId: he.id,
    });

    const candidate: WokenCueCandidate = {
      hyperedgeId: he.id,
      triggerKind: cue.kind,
      fireAt: cue.fireAt,
      decision,
    };
    if (decision.decision === 'allow') allowed.push(candidate);
    else gated.push(candidate);
  }

  log.debug(
    { allowedCount: allowed.length, gatedCount: gated.length, skippedInactiveCount },
    'R2 cue waker pass completed'
  );
  return { allowed, gated, skippedInactiveCount, skippedFlagOff: false };
}
