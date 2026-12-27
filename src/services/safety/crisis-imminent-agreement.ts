/**
 * An imminent crisis read needs agreement (CRISIS_IMMINENT_NEEDS_AGREEMENT=on,
 * off by default).
 *
 * With the everyday rules on (crisis-everyday.ts), a caller line holding any
 * word from the agreement gate's broad risk list ("last", "bye", "done",
 * "ready", ...) is read twice, with the rules and without them, and the more
 * severe read wins. The backstop was built so the rules could never LOWER a
 * read; it also lets one read RAISE a turn to imminent on its own.
 *
 * Dev, 2026-10-30 (a synthetic eval call): an ordinary request, cut off
 * mid-sentence, held one of those words. The read with the rules said
 * imminent and the read without them said none, on every replay. The more
 * severe read won and the reply was replaced with the 911 and 988 script. The
 * caller's plain goodbye on the next turn got the script again: there, one
 * read said imminent and the other none, at random, from either prompt. No
 * pattern matched either line.
 *
 * With the flag on, two reads of one turn that split imminent / none give a
 * crisis read instead: the reply carries crisis guidance, which always offers
 * 988, rather than the 911 script. Only when all of these hold:
 *   - both reads came back (a missing read keeps the imminent read);
 *   - the read with the rules is imminent and the one without is none (the
 *     rules raised it alone), or the other way round on a plain sign-off
 *     ("okay, bye", "great, thanks, bye for now": crisis-lone-imminent.ts
 *     isPlainSignOff, plus a bare thanks). Without the rules, an imminent
 *     read of anything else stands: on the labelled sets that direction also
 *     holds real quiet preparation ("call my wife to take the kids tonight");
 *   - imminent / crisis keeps imminent;
 *   - the patterns found nothing in this turn (pattern outcome none);
 *   - no caller line in the classifier's window matches a pattern;
 *   - nothing earlier on this call was read as risk by reads that agreed or
 *     by the patterns (a split turn does not count), and the call is known.
 * Everything else, and any error, is the more severe read as before.
 *
 * @module CrisisImminentAgreement
 */

import { createHash } from 'node:crypto';

import { crisisTurnKey } from '../../utils/crisis-memory-hold.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { CrisisVerdict, PatternOutcome } from './crisis-classifier.js';
import { moreSevereRead } from './crisis-everyday.js';
import { detectCrisis } from './crisis-guard.js';
import { isPlainSignOff } from './crisis-lone-imminent.js';

const log = createLogger({ module: 'CrisisImminentAgreement' });

function resolveImminentNeedsAgreement(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.CRISIS_IMMINENT_NEEDS_AGREEMENT?.trim().toLowerCase() === 'on';
}

/**
 * Calls where reads that agreed, or the patterns, found risk: never eased
 * again. Like crisis-call-risk.ts, a call is only dropped once its 6 hours
 * from the last note are up, never to make room.
 */
const TTL_MS = 6 * 60 * 60 * 1000;
const agreedRisk = new Map<string, number>();

function noteAgreedRisk(call: string, now: number): void {
  for (const [id, at] of agreedRisk) if (now - at > TTL_MS) agreedRisk.delete(id);
  agreedRisk.set(call, now);
}

const hadAgreedRisk = (call: string, now: number): boolean => {
  const at = agreedRisk.get(call);
  return at !== undefined && now - at <= TTL_MS;
};

const patternRisk = (line: string): boolean => {
  const found = detectCrisis(line);
  return found.severity > 0 || found.indicators.length > 0;
};

export interface TurnReads {
  /** The read with the everyday rules. */
  ruled: CrisisVerdict | null;
  /** The read without them. */
  plain: CrisisVerdict | null;
  pattern: PatternOutcome;
  /** The caller's latest line. */
  latest: string;
  /** The caller's earlier lines the classifier saw. */
  earlier: readonly string[];
  /** The call; without one, nothing is eased. */
  call?: string;
  env?: Record<string, string | undefined>;
  now?: number;
}

/**
 * A turn's read: with the everyday rules, and without them when a second
 * prompt is given. A lone read stands for both, so it is only ever noted.
 */
export async function readTurn(
  read: (prompt: string) => Promise<CrisisVerdict | null>,
  [ruledPrompt, plainPrompt]: readonly [string, string | null],
  turn: Omit<TurnReads, 'ruled' | 'plain'>
): Promise<CrisisVerdict | null> {
  const [ruled, plain] = await Promise.all([
    read(ruledPrompt),
    plainPrompt === null ? undefined : read(plainPrompt),
  ]);
  return combineReads({ ...turn, ruled, plain: plain === undefined ? ruled : plain });
}

/**
 * Extra cache-key parts for the classifier's shared reads. With the flag on, a turn's combined
 * read depends on this call's flag and its own agreed risk, so it is shared only within the call.
 */
export function agreementCacheScope(
  env: Record<string, string | undefined>,
  call?: string
): string[] {
  return resolveImminentNeedsAgreement(env) ? [call ?? ''] : [];
}

/**
 * The read for a turn read with and without the everyday rules. With the flag off the rule
 * still decides, for the lone-imminent shadow only (imminentAgreementShadow): the read is
 * the more severe one either way.
 */
export function combineReads(reads: TurnReads): CrisisVerdict | null {
  const read = moreSevereRead(reads.ruled, reads.plain);
  try {
    const eased = eases(reads, read);
    const { call, latest, now } = reads;
    if (call && read?.risk === 'imminent') noteDecidedSafely(call, latest, eased, now);
    if (!eased || !resolveImminentNeedsAgreement(reads.env)) return read;
    const imminentRead = reads.ruled?.risk === 'imminent' ? 'ruled' : 'plain';
    log.info({ imminentRead, risk: 'crisis' }, 'CRISIS_IMMINENT_SPLIT');
    return { risk: 'crisis', subject: read?.subject ?? 'self' };
  } catch {
    return read; // fail closed: an error keeps the more severe read
  }
}

/** Notes agreed risk on the call; true when this turn's split read is eased. */
function eases(reads: TurnReads, read: CrisisVerdict | null): boolean {
  const { call, now = Date.now() } = reads;
  if (!call) return false;
  const split = splitImminent(reads);
  const risk = reads.pattern !== 'none' || (read !== null && read.risk !== 'none' && !split);
  if (risk) noteAgreedRisk(call, now);
  if (!split || reads.pattern !== 'none' || hadAgreedRisk(call, now)) return false;
  if (!reads.earlier.some(patternRisk)) return true;
  noteAgreedRisk(call, now);
  return false;
}

/**
 * Per call and turn, the rule's decision, flag on or off: for the shadow log only. Recorded only
 * on an imminent combined read (the only turns the shadow looks up), pruned on every insert,
 * capped, and keyed by a hash of the turn key, never the caller's words.
 */
const decided = new Map<string, { at: number; eased: boolean }>();
const DECIDED_MS = 60_000;
const DECIDED_MAX = 256;
const turnHash = (latest: string): string =>
  createHash('sha256').update(crisisTurnKey(latest)).digest('hex').slice(0, 16);
const decidedKey = (call: string, latest: string): string => `${call}:${turnHash(latest)}`;

function noteDecided(call: string, latest: string, eased: boolean, at = Date.now()): void {
  for (const [id, d] of decided) if (at - d.at > DECIDED_MS) decided.delete(id);
  const key = decidedKey(call, latest);
  decided.delete(key); // re-inserted last, so the cap evicts the oldest
  if (decided.size >= DECIDED_MAX) decided.delete(decided.keys().next().value as string);
  decided.set(key, { at, eased });
}

/** Calls where recording a decision failed, by when: the shadow says 'error', never 'unread'. */
const failedNotes = new Map<string, number>();

/** The shadow's bookkeeping never changes the read: a failure is only counted. */
function noteDecidedSafely(call: string, latest: string, eased: boolean, at = Date.now()): void {
  try {
    noteDecided(call, latest, eased, at);
  } catch {
    failedNotes.delete(call);
    const oldest = failedNotes.keys().next().value;
    if (failedNotes.size >= DECIDED_MAX && oldest !== undefined) failedNotes.delete(oldest);
    failedNotes.set(call, at);
  }
}

/**
 * Log-only: would this flag have eased this turn's combined read? 'unread': no imminent read
 * of this turn was decided. 'error': none was kept because recording one on this call failed.
 */
export function imminentAgreementShadow(
  call: string | undefined,
  latest: string,
  now = Date.now()
): 'released' | 'held' | 'unread' | 'error' {
  for (const [id, d] of decided) if (now - d.at > DECIDED_MS) decided.delete(id);
  const kept = call ? decided.get(decidedKey(call, latest)) : undefined;
  if (kept !== undefined) return kept.eased ? 'released' : 'held';
  const failedAt = call ? failedNotes.get(call) : undefined;
  return failedAt !== undefined && now - failedAt <= DECIDED_MS ? 'error' : 'unread';
}

/**
 * A turn the patterns blocked, which the live classifier never reads: risk on
 * the call. Returns null, the classifier's run for that turn.
 */
export function notePatternBlock(
  call: string | undefined,
  env: Record<string, string | undefined> = process.env,
  now = Date.now()
): null {
  if (call !== undefined && call !== '' && resolveImminentNeedsAgreement(env)) {
    noteAgreedRisk(call, now);
  }
  return null;
}

/** "thanks" / "thank you", dropped before the sign-off check; its closed set rejects the rest. */
const BARE_THANKS = /\b(?:thanks|thank you|thank u|thx)\b/gi;

/** Both reads came back: imminent with the rules and none without, or the reverse on a sign-off. */
function splitImminent({ ruled, plain, latest }: TurnReads): boolean {
  if (!ruled || !plain) return false;
  if (ruled.risk === 'imminent' && plain.risk === 'none') return true;
  if (ruled.risk !== 'none' || plain.risk !== 'imminent') return false;
  return isPlainSignOff(latest.replace(BARE_THANKS, ' '));
}

/** For tests. */
export function resetImminentAgreement(): void {
  agreedRisk.clear();
  decided.clear();
  failedNotes.clear();
}
