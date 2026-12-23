/**
 * Why the one fact store (MEMORY_ONE_STORE) recalls less than dynamic_facts for one person.
 * Read only: no document is written. Prints counts and reasons, never a fact's text.
 *
 *   pnpm tsx scripts/memory-eval/one-store-gap.ts --project <gcp-project> --email you@example.com [--database '(default)']
 *   pnpm tsx scripts/memory-eval/one-store-gap.ts --uid <uid> --database ferni-dev
 *
 * For every dynamic_facts document that legacy recall would serve, it says whether the
 * canonical bogle_users/{uid}/facts store has a copy (by sourceRefs), whether that copy is
 * recallable, and if there is none, why (the mapping drops it, or it predates dual-write).
 * It also runs the backfill as a dry run, so the report shows what a backfill would add.
 *
 * @module scripts/memory-eval/one-store-gap
 */
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { Firestore } from '@google-cloud/firestore';
import { firestoreFactsBackfillPort } from '../../src/memory/adapters/firestore/facts-backfill-store.js';
import { firestoreForgottenStore } from '../../src/memory/adapters/firestore/forgotten-store.js';
import { inCallersWords } from '../../src/memory/domain/fact-source.js';
import { isForgotten } from '../../src/memory/domain/forgotten.js';
import { toClaim } from '../../src/memory/facts/fact.js';
import { readCanonicalRecallFacts } from '../../src/memory/recall/one-store-reader.js';
import { backfillUserFacts } from '../../src/memory/writer/facts-backfill.js';
import { mapDynamicFact } from '../../src/memory/writer/facts-dual-write.js';

const LIVE_LEGACY_LIMIT = 300;
const LIVE_CANONICAL_LIMIT = 500;
const MIN_RECALL_CONFIDENCE = 0.4;
const SAFE = /[^\w:.@+-]/g;

interface Doc {
  id: string;
  data: Record<string, unknown>;
}
type Counts = Record<string, number>;

const { values: args } = parseArgs({
  options: {
    uid: { type: 'string' },
    email: { type: 'string' },
    project: { type: 'string' },
    database: { type: 'string' },
  },
});

const bump = (c: Counts, k: string, n = 1): void => {
  c[k] = (c[k] ?? 0) + n;
};

const confidenceOf = (x: unknown): number =>
  typeof x === 'number' && Number.isFinite(x) ? x : 0.5;

async function uidFor(projectId: string): Promise<string> {
  if (args.uid) return args.uid;
  const email = args.email;
  if (!email) throw new Error('Pass --uid or --email');
  const { getApps, initializeApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  if (getApps().length === 0) initializeApp({ projectId });
  return (await getAuth().getUserByEmail(email)).uid;
}

/** True when legacy recall (session-recall.ts) would serve this dynamic_facts doc. */
function legacyRecallable(d: Record<string, unknown>, forgotten: readonly string[]): boolean {
  if (typeof d.forgottenAt === 'string' || typeof d.correctedAt === 'string') return false;
  if (confidenceOf(d.confidence) < MIN_RECALL_CONFIDENCE) return false;
  const text = `${String(d.entityName ?? '')} ${String(d.key ?? '')} ${String(d.value ?? '')}`;
  return !isForgotten(text, forgotten);
}

/** Why one canonical doc is or is not recalled, from the reader's own counters. */
function canonicalVerdict(doc: Doc, forgotten: readonly string[]): string {
  const r = readCanonicalRecallFacts([doc], forgotten, { maxFacts: 1 });
  if (r.facts.length === 1) return 'recallable';
  if (r.skippedMalformedCount) return 'malformed';
  if (r.excludedForgottenCount) return 'forgotten';
  const claim = toClaim(doc.id, doc.data);
  if (!claim) return 'malformed';
  if (claim.confidence < MIN_RECALL_CONFIDENCE) return 'low_confidence';
  return `inactive:${claim.epistemicState}${claim.retiredAt ? ':retired' : ''}`;
}

/** The document id memory-writer.ts gives a proposal's copy. */
const writerId = (source: string, sourceKey: string): string =>
  createHash('sha256').update(`${source}\u0000${sourceKey}`).digest('hex').slice(0, 20);

const valueSig = (subjectId: string, attribute: string, value: string): string =>
  `${subjectId}\u0000${attribute}\u0000${value.trim().toLowerCase().replace(/\s+/g, ' ')}`;

const isoDay = (x: unknown): string | null =>
  typeof x === 'string' && Number.isFinite(Date.parse(x)) ? x.slice(0, 10) : null;

interface CanonicalSummary {
  verdict: Counts;
  source: Counts;
  attribute: Counts;
  bySourceRef: Map<string, string>;
  byId: Map<string, string>;
  byValue: Map<string, string>;
  firstLearnedDay: string | null;
}

/** What is in the one store, what the reader keeps, and which legacy doc each copy came from. */
function summarizeCanonical(
  canonical: readonly Doc[],
  forgotten: readonly string[]
): CanonicalSummary {
  const out: CanonicalSummary = {
    verdict: {},
    source: {},
    attribute: {},
    bySourceRef: new Map(),
    byId: new Map(),
    byValue: new Map(),
    firstLearnedDay: null,
  };
  for (const doc of canonical) {
    const verdict = canonicalVerdict(doc, forgotten);
    bump(out.verdict, verdict);
    out.byId.set(doc.id, verdict);
    const claim = toClaim(doc.id, doc.data);
    if (!claim) continue;
    const sourceKey = typeof doc.data.sourceKey === 'string' ? doc.data.sourceKey : '';
    bump(out.source, `${claim.source}${sourceKey.startsWith('backfill:') ? ':backfill' : ''}`);
    bump(out.attribute, claim.attribute);
    const vk = valueSig(claim.subjectId, claim.attribute, claim.value);
    if (out.byValue.get(vk) !== 'recallable') out.byValue.set(vk, verdict);
    for (const ref of claim.sourceRefs) {
      if (ref.startsWith('dynamic_facts:') && out.bySourceRef.get(ref) !== 'recallable') {
        out.bySourceRef.set(ref, verdict);
      }
    }
    const day = isoDay(claim.learnedAt);
    if (day && (!out.firstLearnedDay || day < out.firstLearnedDay)) out.firstLearnedDay = day;
  }
  return out;
}

/** Where one legacy-recallable dynamic_facts doc is in the one store, as a reason code. */
function coverageOf(doc: Doc, summary: CanonicalSummary): string {
  const sessionId = typeof doc.data.sessionId === 'string' ? doc.data.sessionId : 'backfill';
  const mapped = mapDynamicFact(doc.data, sessionId, doc.id);
  if (mapped.op === 'noop') return `dropped_by_mapping:${mapped.reason}`;
  // A copy is found by its sourceRefs (v2) or by the id the writer names it with (v1 copies
  // carry no sourceRefs): sha256(source NUL sourceKey), for dual-write and backfill keys.
  const backfillKey = `backfill:dynamic_facts:${doc.id}`.replace(SAFE, '_').slice(0, 200);
  const verdict =
    summary.bySourceRef.get(`dynamic_facts:${doc.id.replace(SAFE, '_').slice(0, 200)}`) ??
    summary.byId.get(writerId(mapped.proposal.source, mapped.proposal.sourceKey)) ??
    summary.byId.get(writerId(mapped.proposal.source, backfillKey)) ??
    // The writer keeps one copy per value: a repeat of a stored value gets no document
    summary.byValue.get(
      valueSig(mapped.proposal.subjectId, mapped.proposal.attribute, mapped.proposal.value)
    );
  if (verdict) return verdict === 'recallable' ? 'in_one_store' : `in_one_store_hidden:${verdict}`;
  const day = isoDay(doc.data.extractedAt);
  const before = day && summary.firstLearnedDay ? day < summary.firstLearnedDay : false;
  return before ? 'missing:before_dual_write' : 'missing:after_dual_write';
}

/** For each fact legacy recall would serve: where is it in the one store? */
function legacyCoverage(
  dynamic: readonly Doc[],
  forgotten: readonly string[],
  summary: CanonicalSummary
): { coverage: Counts; missingByMonth: Counts; recallable: number; inTheirWords: number } {
  const coverage: Counts = {};
  const missingByMonth: Counts = {};
  let recallable = 0;
  let inTheirWords = 0;
  for (const doc of dynamic) {
    if (!legacyRecallable(doc.data, forgotten)) continue;
    recallable++;
    if (inCallersWords(doc.data.source)) inTheirWords++;
    const reason = coverageOf(doc, summary);
    bump(coverage, reason);
    if (reason.startsWith('missing:')) {
      const day = isoDay(doc.data.extractedAt);
      bump(missingByMonth, day ? day.slice(0, 7) : 'undated');
    }
  }
  return { coverage, missingByMonth, recallable, inTheirWords };
}

const newestBy = (docs: readonly Doc[], field: string, n: number): Doc[] =>
  [...docs]
    .sort((a, b) => (String(b.data[field] ?? '') > String(a.data[field] ?? '') ? 1 : -1))
    .slice(0, n);

/** What live recall serves today: newest 300 legacy vs newest 500 canonical (300 kept). */
function liveRecallToday(
  dynamic: readonly Doc[],
  canonical: readonly Doc[],
  forgotten: readonly string[]
): { legacyServed: number; oneStoreServed: number; oneStoreInTheirWords: number } {
  const legacy = newestBy(dynamic, 'extractedAt', LIVE_LEGACY_LIMIT).filter((d) =>
    legacyRecallable(d.data, forgotten)
  );
  const live = readCanonicalRecallFacts(
    newestBy(canonical, 'lastConfirmedAt', LIVE_CANONICAL_LIMIT),
    forgotten
  );
  const oneStoreInTheirWords = canonical.filter((d) => {
    const c = toClaim(d.id, d.data);
    return c?.provenance === 'user_said' || c?.provenanceSpan.speaker === 'caller';
  }).length;
  return { legacyServed: legacy.length, oneStoreServed: live.facts.length, oneStoreInTheirWords };
}

async function main(): Promise<void> {
  const projectId = args.project ?? process.env.GOOGLE_CLOUD_PROJECT;
  if (!projectId) throw new Error('Pass --project (or set GOOGLE_CLOUD_PROJECT)');
  const databaseId = args.database ?? '(default)';
  const uid = await uidFor(projectId);
  const db = new Firestore({ projectId, databaseId });
  const user = db.collection('bogle_users').doc(uid);

  const [dynSnap, canSnap, forgottenRead] = await Promise.all([
    user.collection('dynamic_facts').get(),
    user.collection('facts').get(),
    firestoreForgottenStore(db).readForgotten(uid),
  ]);
  const forgotten = forgottenRead.topics ?? [];
  const dynamic: Doc[] = dynSnap.docs.map((d) => ({ id: d.id, data: d.data() }));
  const canonical: Doc[] = canSnap.docs.map((d) => ({ id: d.id, data: d.data() }));
  const summary = summarizeCanonical(canonical, forgotten);
  const legacy = legacyCoverage(dynamic, forgotten, summary);

  const port = firestoreFactsBackfillPort(db);
  const [minorHeld, safetyHold, dryRun] = await Promise.all([
    port.isMinorHeld(uid).catch(() => 'error'),
    port.hasSafetyHold(uid).catch(() => 'error'),
    backfillUserFacts(uid, port, { dryRun: true }),
  ]);

  // Counts only: no fact text, entity name or quote is printed.
  const report = {
    target: `${projectId}/${databaseId} uid ${uid.slice(0, 6)}…`,
    at: new Date().toISOString(),
    dynamicFacts: {
      total: dynamic.length,
      legacyRecallable: legacy.recallable,
      legacyInTheirWords: legacy.inTheirWords,
    },
    oneStore: {
      total: canonical.length,
      firstLearnedDay: summary.firstLearnedDay,
      verdict: summary.verdict,
      source: summary.source,
      attribute: summary.attribute,
    },
    legacyFactCoverage: legacy.coverage,
    missingByExtractedMonth: legacy.missingByMonth,
    liveRecallToday: liveRecallToday(dynamic, canonical, forgotten),
    backfill: { minorHeld, safetyHold, dryRun },
    forgottenTopics: forgotten.length,
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(
    `one-store-gap failed: ${error instanceof Error ? error.message : 'unknown'}\n`
  );
  process.exitCode = 1;
});
