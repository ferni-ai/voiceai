/**
 * The nightly check of saved facts against the calls they came from (NIGHTLY_FACT_AUDIT).
 *
 * After-call sweeps already drop a fact made only of the friend's words before it is saved
 * (memory/dynamic/sweep-caller-said.ts, FACT_SWEEP_CALLER_SAID). Facts saved by other writers,
 * or before that check, never met it. Each night, in the caller's pondering pass, the facts
 * saved in the last week are matched to the call they were saved during (by time: the latest
 * call that started before the fact, within MATCH_WINDOW_MS) and run through the same
 * `friendGuess` check, with the names saved before that call as the names already known. The result is a count in a log line: how many facts were checked, how
 * many were the friend's guess, how many had no call left to check against.
 *
 * Read-only: it marks and changes nothing. Retracting a guessed fact is the memory store's job
 * and comes after these counts show how often it happens. Off: nothing is read.
 *
 * @module intelligence/pondering/fact-audit
 */
import type { Firestore } from '@google-cloud/firestore';

import { flagOn, type Env } from '../../config/env-flag.js';
import { friendGuess, type SaidStore } from '../../memory/index.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'fact-audit' });

/** Facts saved this long ago or less are checked. */
const AUDIT_DAYS = 7;
/** A fact is matched to a call that started at most this long before it was saved. */
const MATCH_WINDOW_MS = 6 * 60 * 60_000;
/** Most facts and calls read per caller per night. */
const MAX_FACTS = 200;
const MAX_CALLS = 20;
const DAY_MS = 86_400_000;

interface AuditFact {
  readonly id: string;
  readonly entityName: string;
  readonly key: string;
  readonly value: string;
  readonly extractedAt: string;
}

/** A call as the audit needs it: when it started and who said what. */
interface AuditCall {
  readonly id: string;
  readonly at: string;
  readonly lines: ReadonlyArray<{ speaker: 'caller' | 'persona'; text: string }>;
}

export interface FactAuditCounts {
  readonly checked: number;
  /** Ids of facts made only of the friend's words on their call. */
  readonly guessed: readonly string[];
  /** Facts whose call is gone (or was never saved), so there was nothing to check. */
  readonly noCall: number;
}

/** The call a fact was saved during: the latest one that started before it, within the window. */
function callFor(calls: readonly AuditCall[], savedAt: string): AuditCall | undefined {
  const t = Date.parse(savedAt);
  if (Number.isNaN(t)) return undefined;
  let best: AuditCall | undefined;
  for (const c of calls) {
    const start = Date.parse(c.at);
    if (Number.isNaN(start) || start > t || t - start > MATCH_WINDOW_MS) continue;
    if (!best || start > Date.parse(best.at)) best = c;
  }
  return best;
}

function auditFacts(facts: readonly AuditFact[], calls: readonly AuditCall[]): FactAuditCounts {
  // Names saved before a call are ones the friend may well say on it; a fact's own name is not.
  const namesBefore = (at: string): string[] => {
    const atMs = Date.parse(at);
    const earlier = facts.filter((f) => f.entityName !== '' && Date.parse(f.extractedAt) < atMs);
    return [...new Set(earlier.map((f) => f.entityName))];
  };
  const checks = new Map<string, ReturnType<typeof friendGuess>>();
  const guessed: string[] = [];
  let checked = 0;
  let noCall = 0;
  for (const fact of facts) {
    const call = callFor(calls, fact.extractedAt);
    if (!call) {
      noCall++;
      continue;
    }
    let isGuess = checks.get(call.id);
    if (!isGuess) {
      isGuess = friendGuess(call.lines, namesBefore(call.at));
      checks.set(call.id, isGuess);
    }
    checked++;
    if (isGuess(fact)) guessed.push(fact.id);
  }
  return { checked, guessed, noCall };
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Facts the caller's store saved since `since` (dynamic_facts, every writer). */
async function readRecentFacts(db: Firestore, uid: string, since: Date): Promise<AuditFact[]> {
  const snap = await db
    .collection('bogle_users')
    .doc(uid)
    .collection('dynamic_facts')
    .where('extractedAt', '>=', since.toISOString())
    .limit(MAX_FACTS)
    .get();
  return snap.docs.flatMap((d) => {
    const x = d.data();
    const fact = {
      id: d.id,
      entityName: str(x.entityName),
      key: str(x.key),
      value: str(x.value),
      extractedAt: str(x.extractedAt),
    };
    return fact.value && fact.extractedAt ? [fact] : [];
  });
}

/** The caller's calls that started after `since`, newest first. */
async function readRecentCalls(
  said: SaidStore,
  uid: string,
  since: Date,
  now: Date
): Promise<AuditCall[]> {
  const ids = (await said.callIds(uid, now)).slice(0, MAX_CALLS);
  const calls: AuditCall[] = [];
  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop -- newest first; stop at the first older call
    const call = await said.call(uid, id);
    if (!call) continue;
    if (Date.parse(call.at) < since.getTime() - MATCH_WINDOW_MS) break;
    calls.push({
      id: call.id,
      at: call.at,
      lines: call.turns.map((t) => ({
        speaker: t.who === 'caller' ? ('caller' as const) : ('persona' as const),
        text: t.text,
      })),
    });
  }
  return calls;
}

export interface FactAuditDeps {
  /** Where the calls are read (memory's firestoreSaidStore, given by the job route). */
  readonly said: SaidStore;
  readonly now?: Date;
  readonly env?: Env;
  readonly readFacts?: (uid: string, since: Date) => Promise<AuditFact[]>;
  readonly readCalls?: (uid: string, since: Date, now: Date) => Promise<AuditCall[]>;
}

/** Checks one caller's recent facts against their calls and logs the counts. */
export async function auditCallerFacts(
  db: Firestore,
  uid: string,
  deps: FactAuditDeps
): Promise<FactAuditCounts | 'off'> {
  const env = deps.env ?? process.env;
  if (!flagOn('NIGHTLY_FACT_AUDIT', env)) return 'off';
  const now = deps.now ?? new Date();
  const since = new Date(now.getTime() - AUDIT_DAYS * DAY_MS);
  const [facts, calls] = await Promise.all([
    (deps.readFacts ?? (async (u, s) => readRecentFacts(db, u, s)))(uid, since),
    (deps.readCalls ?? (async (u, s, n) => readRecentCalls(deps.said, u, s, n)))(uid, since, now),
  ]);
  const counts = auditFacts(facts, calls);
  log.info(
    {
      userId: uid.slice(0, 8),
      checked: counts.checked,
      guessed: counts.guessed.length,
      noCall: counts.noCall,
    },
    'Fact audit: saved facts checked against their calls'
  );
  return counts;
}
