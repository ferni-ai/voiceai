/**
 * Micro-Dream cadence (Post-Call, T+2-5m):
 * - Incremental replay of just-ended call claims and n-ary hyperedges
 * - Immediate entity/edge link updates (deduplicated, excluding forgotten/quarantined/persona items)
 * - Active prospective cue-trigger extraction
 * - Incremental `ego_v2` snapshot patch emission via clean port
 *
 * Pure use-case module: zero Firestore or vendor SDK imports. Zero-PII structured logs.
 *
 * @module intelligence/dreaming/micro-dream
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  createDreamRunCounts,
  type DreamRunCounts,
  type DreamSkipReason,
} from './domain/dream-types.js';
import { dreamingEnabled, type SafetyGateOutcome } from './dream-gates.js';
import type {
  DreamClaimItem,
  DreamHyperedgeItem,
  EgoV2SnapshotPatch,
  EntityEdgeLinkUpdate,
  ExtractedCueTrigger,
  MicroDreamInput,
  MicroDreamPort,
} from './ports/dream-ports.js';

const log = createLogger({ module: 'micro-dream' });

const CUE_CLAIM_ATTRIBUTES: ReadonlySet<string> = new Set([
  'commitment',
  'event_state',
  'birthday',
]);

export interface MicroDreamPlan {
  readonly eligibleClaims: readonly DreamClaimItem[];
  readonly eligibleHyperedges: readonly DreamHyperedgeItem[];
  readonly linkUpdates: readonly EntityEdgeLinkUpdate[];
  readonly cueTriggers: readonly ExtractedCueTrigger[];
  readonly egoPatch: EgoV2SnapshotPatch;
}

function isEligibleClaim(claim: DreamClaimItem): boolean {
  if (claim.forgottenAt !== null) return false;
  if (claim.speaker === 'persona' || claim.speaker === 'callee') return false;
  return claim.epistemicState !== 'quarantined' && claim.epistemicState !== 'retracted';
}

function isEligibleHyperedge(edge: DreamHyperedgeItem): boolean {
  return edge.forgottenAt === null && edge.lifecycle !== 'cancelled';
}

/** Pure deterministic planner for post-call Micro-Dream replay and `ego_v2` patch construction. */
export function planMicroDream(
  input: MicroDreamInput,
  forgetGeneration: number,
  nowIso: string
): MicroDreamPlan {
  const eligibleClaims = input.claims.filter(isEligibleClaim);
  const eligibleHyperedges = input.hyperedges.filter(isEligibleHyperedge);

  const linkMap = new Map<string, EntityEdgeLinkUpdate>();
  const touchedEntities = new Set<string>();
  const cueTriggers: ExtractedCueTrigger[] = [];

  for (const claim of eligibleClaims) {
    touchedEntities.add(claim.subjectId);
    if (claim.objectEntityId && claim.objectEntityId !== claim.subjectId) {
      touchedEntities.add(claim.objectEntityId);
      const key = `claim|${claim.subjectId}|${claim.objectEntityId}|${claim.domain}`;
      if (!linkMap.has(key)) {
        linkMap.set(key, {
          sourceEntityId: claim.subjectId,
          targetEntityId: claim.objectEntityId,
          relationKind: 'claim_relation',
          domain: claim.domain,
          evidenceId: claim.id,
        });
      }
    }
    if (CUE_CLAIM_ATTRIBUTES.has(claim.attribute) && claim.validFrom !== null) {
      cueTriggers.push({
        sourceId: claim.id,
        sourceKind: 'claim',
        triggerKind: 'date_before',
        fireAt: claim.validFrom,
        domain: claim.domain,
      });
    }
  }

  for (const edge of eligibleHyperedges) {
    const participants = [...new Set(edge.participantEntityIds)];
    for (const entityId of participants) touchedEntities.add(entityId);
    for (let i = 0; i < participants.length; i++) {
      for (let j = i + 1; j < participants.length; j++) {
        const [a, b] =
          participants[i]! < participants[j]!
            ? [participants[i]!, participants[j]!]
            : [participants[j]!, participants[i]!];
        const key = `co|${a}|${b}|${edge.domain}`;
        if (!linkMap.has(key)) {
          linkMap.set(key, {
            sourceEntityId: a,
            targetEntityId: b,
            relationKind: 'co_participant',
            domain: edge.domain,
            evidenceId: edge.id,
          });
        }
      }
    }
    const cue = edge.cueTrigger;
    if (cue && cue.firedAt === null && cue.cancelledAt === null) {
      cueTriggers.push({
        sourceId: edge.id,
        sourceKind: 'hyperedge',
        triggerKind: cue.kind,
        fireAt: cue.fireAt,
        domain: edge.domain,
      });
    }
  }

  const egoPatch: EgoV2SnapshotPatch = {
    callId: input.callId,
    forgetGeneration,
    touchedEntityIds: [...touchedEntities].sort(),
    addedClaimIds: eligibleClaims.map((c) => c.id),
    addedHyperedgeIds: eligibleHyperedges.map((h) => h.id),
    activeCueCount: cueTriggers.length,
    patchedAtIso: nowIso,
  };

  return {
    eligibleClaims,
    eligibleHyperedges,
    linkUpdates: [...linkMap.values()],
    cueTriggers,
    egoPatch,
  };
}

export interface MicroDreamExecutionOptions {
  readonly userId: string;
  readonly callId: string;
  readonly periodKey: string;
  readonly forgetGeneration: number;
  readonly now: Date;
  readonly env?: Env;
  readonly verifyBeforeWrite?: () => Promise<SafetyGateOutcome>;
}

export type CadenceExecutionResult =
  | { readonly ok: true; readonly counts: DreamRunCounts }
  | { readonly ok: false; readonly skipReason: DreamSkipReason };

/** Runs the Micro-Dream cadence through `MicroDreamPort` with pre-write forget-generation guard. */
export async function executeMicroDream(
  port: MicroDreamPort,
  opts: MicroDreamExecutionOptions
): Promise<CadenceExecutionResult> {
  if (!dreamingEnabled(opts.env)) return { ok: false, skipReason: 'flag_off' };

  const input = await port.loadCallReplay(opts.userId, opts.callId);
  const plan = planMicroDream(input, opts.forgetGeneration, opts.now.toISOString());

  if (opts.verifyBeforeWrite) {
    const check = await opts.verifyBeforeWrite();
    if (!check.allowed) return { ok: false, skipReason: check.reason };
  }

  const entityLinksUpdated =
    plan.linkUpdates.length > 0
      ? await port.applyEntityEdgeLinks(opts.userId, plan.linkUpdates)
      : 0;
  const cueTriggersExtracted =
    plan.cueTriggers.length > 0 ? await port.recordCueTriggers(opts.userId, plan.cueTriggers) : 0;
  const patched = await port.emitEgoV2Patch(opts.userId, plan.egoPatch);

  const counts = createDreamRunCounts({
    claimsReplayed: plan.eligibleClaims.length,
    hyperedgesProcessed: plan.eligibleHyperedges.length,
    entityLinksUpdated,
    cueTriggersExtracted,
    egoPatchesEmitted: patched ? 1 : 0,
  });

  log.info(
    { uid: opts.userId, cadence: 'micro', periodKey: opts.periodKey, counts },
    'Micro-Dream completed'
  );
  return { ok: true, counts };
}
