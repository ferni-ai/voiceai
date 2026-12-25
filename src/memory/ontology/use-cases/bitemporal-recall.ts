/**
 * Bi-temporal contradiction supersession for Ferni's unified memory ontology.
 *
 * Pure L3:memory domain logic (zero Firestore/vendor imports): a claim that
 * contradicts an active claim in the same slot closes the older one's
 * `validTo` and names its successor, without destroying provenance history.
 *
 * @module memory/ontology/use-cases/bitemporal-recall
 */

import { flagOn, type Env } from '../../../config/env-flag.js';

export function bitemporalMemoryEnabled(env: Env = process.env): boolean {
  return flagOn('BITEMPORAL_MEMORY_ENGINE', env);
}

export interface BiTemporalClaim {
  readonly id: string;
  readonly subjectKey: string;
  readonly predicate: string;
  readonly value: string;
  readonly text: string;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly recordedAt: string;
  readonly confidence: number;
  readonly supersededBy?: string;
}

interface SupersessionOutcome {
  readonly updatedClaims: readonly BiTemporalClaim[];
  readonly supersededIds: readonly string[];
}

function normalizeValue(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * True when `incoming` can be what holds now in place of `claim`: it is still open and began no
 * earlier. A closed claim ("worked at Acme 2015-2017") or one that began first ("worked at Acme
 * in 2015") is history told today, never a change. An unreadable time never replaces.
 */
function replacesNow(claim: BiTemporalClaim, incoming: BiTemporalClaim): boolean {
  return incoming.validTo === null && Date.parse(incoming.validFrom) >= Date.parse(claim.validFrom);
}

/**
 * Apply bi-temporal contradiction supersession: closes `validTo` on any currently
 * active claim sharing `(subjectKey, predicate)` whose normalized `value`
 * contradicts the incoming claim, while preserving full provenance history.
 */
export function supersedeContradictingClaims(
  existing: readonly BiTemporalClaim[],
  incoming: BiTemporalClaim,
  nowIso = incoming.validFrom
): SupersessionOutcome {
  const incomingNorm = normalizeValue(incoming.value);
  const supersededIds: string[] = [];

  const updated = existing.map((claim) => {
    const sameFactSlot =
      claim.subjectKey === incoming.subjectKey && claim.predicate === incoming.predicate;
    const isActive = claim.validTo === null;
    const contradicts = normalizeValue(claim.value) !== incomingNorm;

    if (sameFactSlot && isActive && contradicts && replacesNow(claim, incoming)) {
      supersededIds.push(claim.id);
      return {
        ...claim,
        validTo: nowIso,
        supersededBy: incoming.id,
      };
    }
    return claim;
  });

  return {
    updatedClaims: [...updated, incoming],
    supersededIds,
  };
}
