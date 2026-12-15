/**
 * Pure claim-revision, dependent-traversal, and editability helpers for
 * canonical MEMORY_VIEW Firestore actions.
 *
 * @module memory/storage/canonical-memory-view-helpers
 */

import { createHash } from 'node:crypto';
import { FACT_VERSION, type OntologyClaim } from '../facts/fact.js';
import { buildProvenanceSpan } from '../domain/provenance.js';

const BLOCKED_STATES = new Set(['retracted', 'superseded', 'quarantined']);

export function laterIso(a: string, b: string): string {
  const [ta, tb] = [Date.parse(a), Date.parse(b)];
  return Number.isNaN(ta) ? b : Number.isNaN(tb) || ta >= tb ? a : b;
}

export function deterministicClaimId(oldId: string, value: string, at: string): string {
  return `clm_${createHash('sha256').update(`${oldId}|${value}|${at}`).digest('hex').slice(0, 20)}`;
}

export function collectTransitiveDependents(
  rootId: string,
  all: ReadonlyMap<string, OntologyClaim>
): string[] {
  const dependents = new Set<string>();
  const queue = [rootId];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur) continue;
    for (const [id, claim] of all) {
      if (!dependents.has(id) && id !== rootId && claim.derivedFromIds.includes(cur)) {
        dependents.add(id);
        queue.push(id);
      }
    }
  }
  return [...dependents];
}

export function isEditableClaim(claim: OntologyClaim | null): claim is OntologyClaim {
  return Boolean(
    claim &&
    claim.forgottenAt === null &&
    !claim.retractedByUser &&
    claim.retiredAt === null &&
    !BLOCKED_STATES.has(claim.epistemicState)
  );
}

export function buildCorrectedClaim(
  old: OntologyClaim,
  normalized: string,
  at: string
): Omit<OntologyClaim, 'id'> {
  const { id: _oldId, ...oldBody } = old;
  return {
    ...oldBody,
    v: FACT_VERSION,
    value: normalized,
    validFrom: at,
    validTo: null,
    learnedAt: at,
    retiredAt: null,
    supersededBy: null,
    source: 'manual',
    provenance: 'user_said',
    confidence: 0.98,
    forgottenAt: null,
    lastConfirmedAt: at,
    provenanceSpan: buildProvenanceSpan({
      speaker: 'caller',
      sourceKind: 'app_correction',
      utteredAt: at,
      quotePreview: normalized,
      kind: 'evidence',
    }),
    belief: {
      mean: 0.98,
      variance: 0.01,
      observationCount: 1,
      calibrationBucket: 'direct_confirmed',
    },
    epistemicState: 'corroborated',
    agmLastOp: 'REV',
    supersedesIds: [old.id],
    contradictsIds: [],
    confirmationState: 'confirmed_by_caller',
    retractedByUser: false,
  };
}
