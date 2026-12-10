/**
 * Which facts already in a caller's life ledger aren't Ferni's life, by the
 * same checks FERNI_SELF_MEMORY applies when a fact is saved: jokes and
 * remarks about the call, the caller's own people and pets, and what his
 * biography rules out. Used by scripts/retract-ledger-facts.ts, which reports
 * by default and marks them retracted only with --apply. With
 * SELF_MEMORY_OWN_FACTS, also a role, present job or home his biography never
 * names (not-in-biography, no model), and the save path's narrower checks.
 *
 * @module agents/personas/ledger-retraction
 */

import { consistentWithBiography, lifeFactsOnly, notTheCallers } from './life-ledger.js';
import { notInBiography, ownFactsEnabled, withoutHisPeople } from './self-memory-own.js';

export interface StoredFact {
  id: string;
  fact: string;
}

export type RetractionReason = 'not-his-life' | 'callers' | 'not-in-biography' | 'biography';

export interface Retraction extends StoredFact {
  reason: RetractionReason;
}

/** Checked in chunks so one model answer never has to number hundreds of facts. */
const CHUNK = 40;

export async function planRetractions(
  facts: StoredFact[],
  callerNames: string[],
  biography: string,
  personaName = 'Ferni',
  ask?: (system: string, input: string) => Promise<string>,
  own = ownFactsEnabled()
): Promise<Retraction[]> {
  const out: Retraction[] = [];
  const life = new Set(
    lifeFactsOnly(
      facts.map((f) => f.fact),
      own
    )
  );
  const names = own ? withoutHisPeople(callerNames, biography) : callerNames;
  const mine = new Set(notTheCallers([...life], names, personaName));
  const left: StoredFact[] = [];
  for (const f of facts) {
    if (!life.has(f.fact)) out.push({ ...f, reason: 'not-his-life' });
    else if (!mine.has(f.fact)) out.push({ ...f, reason: 'callers' });
    else if (own && notInBiography(f.fact, biography, personaName))
      out.push({ ...f, reason: 'not-in-biography' });
    else left.push(f);
  }
  for (let i = 0; i < left.length; i += CHUNK) {
    const chunk = left.slice(i, i + CHUNK);
    const kept = new Set(
      await consistentWithBiography(personaName, chunk.map((f) => f.fact), biography, ask)
    );
    for (const f of chunk) if (!kept.has(f.fact)) out.push({ ...f, reason: 'biography' });
  }
  return out;
}
