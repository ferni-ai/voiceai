/**
 * Semantic recall over the one fact store (MEMORY_ONE_STORE=on, RECALL_VECTOR_INDEX=on).
 *
 * Fact vectors live on the dynamic_facts documents. A claim in the one store names the
 * document it came from (sourceRefs "dynamic_facts:<id>"), so a vector found there is
 * answered with the claim, as the one store holds it now. A document whose claim was
 * retired, forgotten or never kept answers nothing: the one store decides what is true.
 *
 * Pure: takes documents already read, no Firestore.
 *
 * @module memory/recall/one-store-vectors
 */
import type { Env } from '../../config/env-flag.js';
import { readCanonicalRecallFacts, type RawCanonicalFactDoc } from './one-store-reader.js';
import { withoutPersonaSubjects, type RecallFact } from './session-recall.js';

/** Where the store puts a dynamic_facts document's own id, beside its fields. */
export const FACT_DOC_ID = 'factDocId';

const REF = 'dynamic_facts:';

/** The claims by the dynamic_facts document each one came from. */
export function claimsBySourceDoc(
  claims: readonly RawCanonicalFactDoc[]
): ReadonlyMap<string, readonly RawCanonicalFactDoc[]> {
  const byDoc = new Map<string, RawCanonicalFactDoc[]>();
  for (const claim of claims) {
    const refs = Array.isArray(claim.data.sourceRefs) ? claim.data.sourceRefs : [];
    for (const ref of refs) {
      if (typeof ref !== 'string' || !ref.startsWith(REF)) continue;
      const id = ref.slice(REF.length);
      byDoc.set(id, [...(byDoc.get(id) ?? []), claim]);
    }
  }
  return byDoc;
}

/** What the one store says now for a dynamic_facts document; nothing when it no longer holds it. */
export function currentFactOf(
  doc: Record<string, unknown>,
  byDoc: ReadonlyMap<string, readonly RawCanonicalFactDoc[]>,
  forgotten: readonly string[],
  env: Env = process.env
): RecallFact | undefined {
  const id = doc[FACT_DOC_ID];
  // Marked on the old document only: a forget or correction still waiting to reach the claim.
  if (typeof id !== 'string' || typeof doc.forgottenAt === 'string') return undefined;
  if (typeof doc.correctedAt === 'string') return undefined;
  const { facts } = readCanonicalRecallFacts(byDoc.get(id) ?? [], forgotten, { env });
  return withoutPersonaSubjects(facts)[0];
}
