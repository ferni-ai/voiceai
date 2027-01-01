/**
 * Count-only probe: how many stored persona_told facts FERNI_SELF_MEMORY's filter would drop, by
 * reason, on the DEV database only. Reads at most CAP documents; writes nothing.
 *
 * It prints counts and reason codes only: never a fact's text, a user id or a name. The filter
 * is planRetractions (agents/personas/ledger-retraction.ts), the checks the flag adds when a fact
 * is saved, with each persona's own name and each caller's people and pets. Facts already
 * retracted or superseded are counted apart and not checked.
 *
 * The biography check is not run: it asks a model, and stored facts never go to a model for a
 * measurement. It gets no biography, so it returns before asking (consistentWithBiography).
 *
 * Refuses unless FIRESTORE_DATABASE is ferni-dev: prod numbers need the owner's ask first.
 *
 *   GOOGLE_CLOUD_PROJECT=johnb-2025 FIRESTORE_DATABASE=ferni-dev \
 *     npx tsx scripts/self-memory/dev-probe.ts
 */
import { pathToFileURL } from 'node:url';
import { getFirestoreDatabase } from '../../src/config/environment.js';
import { firestoreCallerNames, personaDisplayName } from '../../src/agents/personas/life-ledger.js';
import { planRetractions, type StoredFact } from '../../src/agents/personas/ledger-retraction.js';

export const DEV_DATABASE = 'ferni-dev';
/** The most persona_told documents one run reads: no unbounded collectionGroup scan. */
export const CAP = 5000;

/** One stored fact as the probe reads it: whose, which persona, and its state. */
export interface ProbeFact extends StoredFact {
  userId: string;
  personaId: string;
  retracted?: boolean;
  supersededAt?: string;
}

export interface ProbeCounts {
  facts: number;
  callers: number;
  personas: Record<string, number>;
  alreadyRetracted: number;
  superseded: number;
  wouldDrop: { 'not-his-life': number; callers: number };
  /** True when the read stopped at CAP, so the counts cover only part of the store. */
  capped: boolean;
}

/** Why the probe refuses to read, or null when the database is the dev one. */
export function refusal(database: string): string | null {
  return database === DEV_DATABASE
    ? null
    : `Refusing: FIRESTORE_DATABASE is "${database}", not ${DEV_DATABASE}. Prod numbers need the owner's ask.`;
}

/** The first `cap` of a read of `cap + 1` documents, and whether there were more. */
export function capped<T>(docs: readonly T[], cap = CAP): { docs: T[]; capped: boolean } {
  return { docs: docs.slice(0, cap), capped: docs.length > cap };
}

/** The filter's drops over stored facts, as counts only. No fact goes to a model. */
export async function countDrops(
  facts: readonly ProbeFact[],
  namesOf: (userId: string) => Promise<string[]>,
  wasCapped = false
): Promise<ProbeCounts> {
  const counts: ProbeCounts = {
    facts: 0,
    callers: 0,
    personas: {},
    alreadyRetracted: 0,
    superseded: 0,
    wouldDrop: { 'not-his-life': 0, callers: 0 },
    capped: wasCapped,
  };
  const groups = new Map<string, ProbeFact[]>();
  for (const f of facts) {
    if (f.retracted === true) counts.alreadyRetracted += 1;
    else if (f.supersededAt) counts.superseded += 1;
    else {
      const key = `${f.userId}\u0000${f.personaId}`;
      groups.set(key, [...(groups.get(key) ?? []), f]);
    }
  }
  const callers = new Set<string>();
  for (const group of groups.values()) {
    const { userId, personaId } = group[0]!;
    callers.add(userId);
    counts.facts += group.length;
    counts.personas[personaId] = (counts.personas[personaId] ?? 0) + group.length;
    const names = await namesOf(userId).catch(() => []);
    // An empty biography: the biography check keeps every fact without asking a model.
    // With no biography, planRetractions never returns 'biography' or 'not-in-biography'.
    for (const d of await planRetractions(group, names, '', personaDisplayName(personaId))) {
      if (d.reason === 'not-his-life' || d.reason === 'callers') counts.wouldDrop[d.reason] += 1;
    }
  }
  counts.callers = callers.size;
  return counts;
}

/** The probe's whole output: counts and reason codes, nothing else. */
export function formatCounts(c: ProbeCounts): string {
  const dropped = c.wouldDrop['not-his-life'] + c.wouldDrop.callers;
  const personas = Object.entries(c.personas)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, n]) => `${id} ${n}`)
    .join(', ');
  return [
    `persona_told on ${DEV_DATABASE}: ${c.facts} facts checked across ${c.callers} callers (${personas || 'none'})` +
      (c.capped ? `; capped: read stopped at ${CAP} documents` : ''),
    `not checked: ${c.alreadyRetracted} already retracted, ${c.superseded} superseded`,
    `would drop ${dropped} of ${c.facts}: not-his-life ${c.wouldDrop['not-his-life']}, callers ${c.wouldDrop.callers}, ` +
      'biography not measured (stored facts never go to a model)',
  ].join('\n');
}

async function main(): Promise<void> {
  const refused = refusal(getFirestoreDatabase());
  if (refused) {
    process.stderr.write(`${refused}\n`);
    process.exit(2);
  }
  const { getFirestoreDb } = await import('../../src/utils/firestore-utils.js');
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore is not configured (GOOGLE_CLOUD_PROJECT, ADC)');
  const read = capped(
    (
      await db
        .collectionGroup('persona_told')
        .limit(CAP + 1)
        .get()
    ).docs
  );
  const facts: ProbeFact[] = [];
  for (const doc of read.docs) {
    const d = doc.data() as Partial<ProbeFact>;
    const userId = doc.ref.parent.parent?.id;
    if (!userId || typeof d.fact !== 'string' || typeof d.personaId !== 'string') continue;
    facts.push({
      id: doc.id,
      fact: d.fact,
      userId,
      personaId: d.personaId,
      retracted: d.retracted,
      supersededAt: d.supersededAt,
    });
  }
  process.stdout.write(
    `${formatCounts(await countDrops(facts, firestoreCallerNames, read.capped))}\n`
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(
    () => process.exit(0),
    (error: unknown) => {
      // The error's class only: a Firestore error can quote a document.
      process.stderr.write(
        `dev-probe failed: ${error instanceof Error ? error.name : 'unknown error'}\n`
      );
      process.exit(1);
    }
  );
}
