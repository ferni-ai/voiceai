/**
 * FACTS_V1_READS_V2: the one-store backfill writes v2 claims whatever ONTOLOGY_CLAIM_V2
 * says, and the writer's v1 path skipped every one as unreadable. With the flag on, the
 * v1 path reads a native v2 claim as the v1 fact it carries, and a claim it changes is
 * written back as v2 through the writer's one v2 serialiser (claimWrite), every v2 field
 * kept: sourceRefs above all, since forgetting a legacy fact finds its claims by them.
 *
 * @module memory/writer/v1-reads-v2
 */
import { FACT_VERSION, FACT_VERSION_V1, toClaim, toFactV1 } from '../facts/fact.js';
import type { FactV1, OntologyClaim } from '../facts/fact.js';
import { claimWrite, v1Write, type StoredWrite } from './stored-fact-writes.js';

/** v2 claims the v1 path read as v1, by id, so their writes go back as v2. */
export type V2Seen = Map<string, OntologyClaim>;

/** Readable, but no longer true by its v2 state alone: v1 has no field for that. */
export const ENDED = 'ended';

/** A native v2 claim stored at this id, else null (v1 documents and bad shapes). */
export function storedClaim(id: string, data: unknown): OntologyClaim | null {
  const c = toClaim(id, data);
  return c && (data as { v?: unknown }).v === FACT_VERSION ? c : null;
}

/** The v1 fact a v2 claim carries, checked by the strict v1 parser; null if it carries none. */
export function v1View(c: OntologyClaim): FactV1 | null {
  // prettier-ignore
  const { v: _v, id, provenanceSpan: _ps, corroborations: _co, belief: _b, epistemicState: _es,
    agmLastOp: _op, scope: _sc, supersedesIds: _si, contradictsIds: _ci, derivedFromIds: _di,
    confirmationState: _cs, retractedByUser: _r, sourceRefs: _sr, ...v1 } = c;
  return toFactV1(id, { ...v1, v: FACT_VERSION_V1 });
}

const endedByState = (c: OntologyClaim): boolean =>
  c.validTo === null &&
  c.retiredAt === null &&
  (c.epistemicState === 'quarantined' ||
    c.epistemicState === 'retracted' ||
    c.epistemicState === 'superseded');

/** A stored v2 claim as v1 (recorded in `seen`), ENDED, or null when it is not one. */
export function readClaimAsV1(
  id: string,
  data: unknown,
  seen: V2Seen
): FactV1 | typeof ENDED | null {
  const claim = storedClaim(id, data);
  if (!claim) return null;
  if (endedByState(claim)) return ENDED;
  const view = v1View(claim);
  if (view) seen.set(id, claim);
  return view;
}

/**
 * The claim with the v1 path's change: the four fields v1 reconciliation moves
 * (lastConfirmedAt on a repeat; validTo, retiredAt, supersededBy when replaced or
 * trimmed). Retired now: superseded by REV, as reconcileV2 would mark it.
 */
function withV1Change(c: OntologyClaim, f: FactV1): OntologyClaim {
  const retiredNow = c.retiredAt === null && f.retiredAt !== null;
  return {
    ...c,
    lastConfirmedAt: f.lastConfirmedAt,
    validTo: f.validTo,
    retiredAt: f.retiredAt,
    supersededBy: f.supersededBy,
    ...(retiredNow ? { epistemicState: 'superseded' as const, agmLastOp: 'REV' as const } : {}),
  };
}

/** The v1 path's writes: a fact read from a v2 claim goes back as that claim, never as v1. */
export const v1Writes = (facts: readonly FactV1[], seen?: V2Seen): Array<StoredWrite | null> =>
  facts.map((f) => {
    const claim = seen?.get(f.id);
    return claim ? claimWrite(withV1Change(claim, f)) : v1Write(f);
  });
