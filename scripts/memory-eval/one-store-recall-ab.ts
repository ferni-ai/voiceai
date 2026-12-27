/**
 * Recall A/B for the one fact store: can Ferni still reach a fact, old store vs new?
 * Read only. Prints scores only, never a fact's text.
 *
 *   pnpm tsx scripts/memory-eval/one-store-recall-ab.ts --uid <uid> [--sample 120] [--seed 7]
 *   (FIRESTORE_DATABASE=ferni-dev for dev; default is prod's (default) database)
 *
 * For a stratified sample of the facts legacy recall can serve (by the month they were
 * learned), it builds a probe turn from the fact's own rarest words, the way a caller would
 * bring the topic up, and runs the real snapshot load + recallForTurn once with
 * MEMORY_ONE_STORE off (dynamic_facts) and once on (canonical facts), with and without
 * ONE_STORE_FIDELITY. A probe is a hit when the target fact (same subject and value) is
 * among the facts recalled for that turn. This measures reach: whether the store holds the
 * fact and the snapshot window lets recall find it. Semantic (vector) recall is not used, so
 * both modes are compared on the same lexical path.
 *
 * @module scripts/memory-eval/one-store-recall-ab
 */
import { parseArgs } from 'node:util';
import { firestoreRecallStore } from '../../src/agents/multi-agent/recall-firestore-store.js';
import { getFirestoreDb } from '../../src/utils/firestore-utils.js';
import { readCanonicalRecallFacts } from '../../src/memory/recall/one-store-reader.js';
import {
  contentWords,
  dedupeFacts,
  loadRecallSnapshot,
  recallForTurn,
  type RecallFact,
  type RecallSnapshot,
} from '../../src/memory/recall/session-recall.js';

type Env = Record<string, string | undefined>;
type Counts = Record<string, { probes: number; hits: number }>;

const SELF = /^(speaker|user|me|self)$/i;

const { values: args } = parseArgs({
  options: { uid: { type: 'string' }, sample: { type: 'string' }, seed: { type: 'string' } },
});

/** Small deterministic PRNG, so a run can be repeated with the same sample. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0x100000000;
  };
}

const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ');
const subjectOf = (entity: string): string => (SELF.test(entity.trim()) ? 'self' : norm(entity));
const sig = (f: Pick<RecallFact, 'entity' | 'value'>): string =>
  `${subjectOf(f.entity)}\u0000${norm(f.value)}`;

/** A caller's turn that brings the fact's topic up: its three rarest content words. */
function probeFor(f: RecallFact, df: Map<string, number>): string | null {
  const words = [...contentWords(`${f.key.replace(/_/g, ' ')} ${f.value}`)].sort(
    (a, b) => (df.get(a) ?? 0) - (df.get(b) ?? 0)
  );
  if (words.length === 0) return null;
  const subject = SELF.test(f.entity) ? '' : `${f.entity} `;
  return `so about ${subject}${words.slice(0, 3).join(' ')}`;
}

function stratifiedSample(facts: RecallFact[], n: number, next: () => number): RecallFact[] {
  const byMonth = new Map<string, RecallFact[]>();
  for (const f of facts) {
    const m = f.extractedAt?.slice(0, 7) ?? 'undated';
    byMonth.set(m, [...(byMonth.get(m) ?? []), f]);
  }
  const per = Math.max(1, Math.floor(n / Math.max(1, byMonth.size)));
  const out: RecallFact[] = [];
  for (const group of byMonth.values()) {
    const shuffled = [...group].sort(() => next() - 0.5);
    out.push(...shuffled.slice(0, per));
  }
  return out;
}

/** Every dynamic_facts fact legacy recall would serve, with no newest-300 window. */
async function everyLegacyFact(uid: string): Promise<RecallFact[]> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore is not configured');
  const snap = await db.collection('bogle_users').doc(uid).collection('dynamic_facts').get();
  const forgotten = (await firestoreRecallStore.forgotten?.(uid)) ?? [];
  // One doc at a time, so the snapshot's 300 cap never applies; its filters still do.
  const one = async (data: Record<string, unknown>): Promise<RecallSnapshot> =>
    loadRecallSnapshot(
      {
        facts: async () => Promise.resolve([data]),
        summaries: async () => Promise.resolve([]),
        forgotten: async () => Promise.resolve(forgotten),
      },
      uid
    );
  const snaps = await Promise.all(snap.docs.map(async (d) => one(d.data())));
  return snaps.flatMap((x) => x.facts);
}

/** Every recallable one-store claim, newest learned first, with no window. */
async function wholeOneStore(uid: string): Promise<RecallSnapshot> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore is not configured');
  const snap = await db.collection('bogle_users').doc(uid).collection('facts').get();
  const forgotten = (await firestoreRecallStore.forgotten?.(uid)) ?? [];
  const docs = snap.docs
    .map((d) => ({ id: d.id, data: d.data() }))
    .sort((a, b) => (String(b.data.learnedAt ?? '') > String(a.data.learnedAt ?? '') ? 1 : -1));
  const { facts } = readCanonicalRecallFacts(docs, forgotten, { maxFacts: docs.length });
  return { facts: dedupeFacts(facts), followUps: [] };
}

async function snapshotFor(uid: string, env: Env): Promise<RecallSnapshot> {
  return loadRecallSnapshot(firestoreRecallStore, uid, undefined, { ...process.env, ...env });
}

const isHit = (got: readonly RecallFact[], target: RecallFact): boolean =>
  got.some((f) => sig(f) === sig(target) || norm(f.value).endsWith(norm(target.value)));

/** Hits for every probe in the sample against one arm's snapshot, overall and by month. */
function scoreArm(
  snap: RecallSnapshot,
  sample: readonly RecallFact[],
  df: Map<string, number>
): { total: Counts; byMonth: Counts } {
  const total: Counts = { all: { probes: 0, hits: 0 } };
  const byMonth: Counts = {};
  for (const target of sample) {
    const probe = probeFor(target, df);
    if (!probe) continue;
    const hit = isHit(recallForTurn(snap, probe), target);
    const month = target.extractedAt?.slice(0, 7) ?? 'undated';
    for (const c of [total.all, (byMonth[month] ??= { probes: 0, hits: 0 })]) {
      c.probes++;
      if (hit) c.hits++;
    }
  }
  return { total, byMonth };
}

async function main(): Promise<void> {
  const uid = args.uid;
  if (!uid) throw new Error('Pass --uid');
  const sampleSize = Number(args.sample ?? 120);
  const next = rng(Number(args.seed ?? 7));

  // Ground truth: every fact legacy recall could serve, not only its newest-300 window.
  const all: RecallSnapshot = { facts: dedupeFacts(await everyLegacyFact(uid)), followUps: [] };
  const df = new Map<string, number>();
  for (const f of all.facts) {
    for (const w of contentWords(`${f.key} ${f.value}`)) df.set(w, (df.get(w) ?? 0) + 1);
  }
  const sample = stratifiedSample(all.facts, sampleSize, next);

  const arms: Record<string, Env> = {
    old_store: { MEMORY_ONE_STORE: 'off' },
    one_store: { MEMORY_ONE_STORE: 'on' },
    one_store_fidelity: { MEMORY_ONE_STORE: 'on', ONE_STORE_FIDELITY: 'on' },
  };
  const scored = await Promise.all(
    Object.entries(arms).map(async ([arm, env]) => {
      const snap = await snapshotFor(uid, env);
      return [arm, { ...scoreArm(snap, sample, df), snapshotFacts: snap.facts.length }] as const;
    })
  );
  // What-if arms: recall over every fact each store holds (no newest-300 window).
  const wholeOne = await wholeOneStore(uid);
  scored.push(
    [
      'one_store_whole',
      { ...scoreArm(wholeOne, sample, df), snapshotFacts: wholeOne.facts.length },
    ],
    ['old_store_whole', { ...scoreArm(all as RecallSnapshot, sample, df), snapshotFacts: all.facts.length }] // prettier-ignore
  );
  const result = Object.fromEntries(scored);
  const rate = (c: { probes: number; hits: number }): number =>
    c.probes ? Math.round((c.hits / c.probes) * 1000) / 1000 : 0;
  const report = {
    uid: `${uid.slice(0, 6)}…`,
    database: process.env.FIRESTORE_DATABASE ?? '(default)',
    at: new Date().toISOString(),
    groundTruthFacts: all.facts.length,
    sampled: sample.length,
    arms: Object.fromEntries(
      Object.entries(result).map(([arm, r]) => [
        arm,
        {
          snapshotFacts: r.snapshotFacts,
          hitRate: rate(r.total.all),
          ...r.total.all,
          byMonth: Object.fromEntries(Object.entries(r.byMonth).map(([m, c]) => [m, rate(c)])),
        },
      ])
    ),
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

// The recall modules this imports leave clients open (entity store, model config), so the
// script exits on its own once the report is written.
main()
  .catch((error: unknown) => {
    process.stderr.write(
      `one-store-recall-ab failed: ${error instanceof Error ? error.message : 'unknown'}\n`
    );
    process.exitCode = 1;
  })
  .finally(() => process.exit());
