/**
 * Whether anything on a call has found crisis risk, for CRISIS_TRANSFER_EVERYDAY
 * (crisis-transfer-request.ts): a bare "pass me to Nayan" is only eased on a
 * call where nothing has.
 *
 * Per call, in memory, for 6 hours from the last thing noted:
 * - a pattern match, the crisis script, or a classifier read the agreement
 *   gate or adjudicator let stand (noted by the gate and the turn pipeline);
 * - any classifier read that was not none, or gave no verdict;
 * - a soft check-in;
 * - reads still in flight, which count as risk until they finish.
 * A call with risk noted is never dropped before its 6 hours are up. Every
 * note also holds the call's memory (utils/crisis-memory-hold.ts).
 *
 * CRISIS_GROUNDED_RELEASE (crisis-grounded-release.ts) also asks a narrower
 * question: is there risk on this call that no grounded release explained?
 * crisisRiskThisCall never forgets a release; only unexplainedCrisisRisk does.
 *
 * @module CrisisCallRisk
 */

import { flagOn } from '../../config/env-flag.js';
import {
  beginCrisisRead,
  crisisTurnKey,
  holdForCrisis,
  markCrisisConfirmed,
  noteClearCrisisRead,
  resetCrisisMemoryHold,
} from '../../utils/crisis-memory-hold.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { abuseOnlyRead } from './abuse-disclosure.js';
import { noteAbuseRead } from './abuse-outreach-hold.js';

const log = createLogger({ module: 'CrisisCallRisk' });

const TTL_MS = 6 * 60 * 60 * 1000;

/** Calls with risk noted, least recently noted first. */
const risky = new Map<string, number>();
/**
 * Calls whose only risk so far is classifier reads that gave no verdict (a timeout or an error),
 * for CRISIS_NO_VERDICT_LIFTS_ON_CLEAN (#2419): a later clean none lifts that risk.
 */
const noVerdictOnly = new Set<string>();
/**
 * Per call: each turn's finished reads, true while every one gave a none or low verdict
 * (turnReadLow). Any other verdict, or none at all, sticks as false for that turn.
 */
const finishedLow = new Map<string, Map<string, boolean>>();
/** Per call: reads in flight, by the caller words they read (a turn). */
const pending = new Map<string, Map<string, number>>();
/**
 * Per call, for unexplainedCrisisRisk: whether risk was ever noted with no
 * turn (a pattern match, a script that stood), the turns whose reads noted
 * risk, and the turns a grounded release explained.
 */
interface RiskNotes {
  turnless: boolean;
  turns: Set<string>;
  explained: Set<string>;
  /** Anything noted besides an abuse-only read (notePatternRisk), for selfRiskThisCall. */
  self: boolean;
}
const notes = new Map<string, RiskNotes>();
const notesOf = (sessionId: string): RiskNotes => {
  let kept = notes.get(sessionId);
  if (!kept) {
    kept = { turnless: false, turns: new Set(), explained: new Set(), self: false };
    notes.set(sessionId, kept);
  }
  return kept;
};

const turnOf = crisisTurnKey;

/**
 * Per call, for crisisRiskNotedBeforeTurn: a count that orders the call's first risk note and
 * each turn's first read (a count, no clock), each turn's first read in it by its caller words,
 * and when the call was last seen.
 */
interface TurnOrder {
  at: number;
  count: number;
  turns: Map<string, number>;
}
const turnOrders = new Map<string, TurnOrder>();
/** Per call: when risk was first noted, in the call's count. Dropped with the call's notes. */
const firstNoted = new Map<string, number>();

/** This call's turn order, seen now; calls not seen for 6 hours are dropped. */
function turnOrderOf(sessionId: string, now: number): TurnOrder {
  for (const [id, seen] of turnOrders) if (now - seen.at > TTL_MS) turnOrders.delete(id);
  const seen = turnOrders.get(sessionId) ?? { at: now, count: 0, turns: new Map<string, number>() };
  seen.at = now;
  turnOrders.set(sessionId, seen);
  return seen;
}

/** The turn key noteCrisisRisk takes for these caller words (as trackCrisisRead keys them). */
export const crisisTurnOf = turnOf;

/** Told of every risk noted: the call, and the caller words whose read noted it, when known. */
type RiskListener = (sessionId: string, turn: string | undefined) => void;
const listeners = new Set<RiskListener>();

/**
 * Hear of every risk noted on any call (crisis-lone-imminent.ts drops its
 * snapshots). Returns a function that stops listening (call-wrap-up.ts listens
 * only while a call is ending).
 */
export function onCrisisRiskNoted(listener: RiskListener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Told when a classifier read of a call's caller words starts (call-wrap-up.ts waits on it). */
type ReadListener = (sessionId: string, words: string) => void;
const readListeners = new Set<ReadListener>();

/**
 * Hear of every crisis read that starts: the call, and the caller words read.
 * Returns a function that stops listening.
 */
export function onCrisisReadStarted(listener: ReadListener): () => void {
  readListeners.add(listener);
  return () => void readListeners.delete(listener);
}

/** A classifier read of these caller words (or words holding them) is in flight on this call. */
export function turnReadInFlight(sessionId: string, latest: string): boolean {
  const reads = pending.get(sessionId);
  const turn = turnOf(latest);
  if (!reads || !turn) return false;
  return [...reads.keys()].some((t) => t === turn || t.includes(turn) || turn.includes(t));
}

/** A classifier read of this call's caller words is still in flight. */
export function crisisReadInFlight(sessionId: string): boolean {
  return pending.has(sessionId);
}

/** For tests: how many listeners are attached. */
export function crisisRiskListenerCount(): number {
  return listeners.size;
}

/**
 * @internal Exported for tests - how many calls keep a first-note mark (dropped with the call's
 * notes on expiry and reset).
 */
export function crisisFirstNotedCount(): number {
  return firstNoted.size;
}

/**
 * Note risk on this call, moving it to the back. Only expired calls are ever
 * dropped. `turn` is the caller words whose read found it, when one did.
 */
export function noteCrisisRisk(
  sessionId: string | undefined,
  now = Date.now(),
  turn?: string
): void {
  noteRisk(sessionId, now, turn, true);
}

/**
 * Note a pattern read's risk on this call. A read that found only someone hurting the caller
 * (abuseOnlyRead) is risk for everything noteCrisisRisk serves, but not for selfRiskThisCall. A
 * gentle 988 offer's read has no indicators (screenIdeation), so it is always risk to the caller.
 * A read that tells of abuse also holds the call's outreach (abuse-outreach-hold.ts).
 */
export function notePatternRisk(
  sessionId: string | undefined,
  read: { indicators: readonly string[] },
  now = Date.now()
): void {
  markCrisisConfirmed(sessionId);
  noteRisk(sessionId, now, undefined, !abuseOnlyRead(read));
  noteAbuseRead(sessionId, read, now);
}

function noteRisk(
  sessionId: string | undefined,
  now: number,
  turn: string | undefined,
  self: boolean,
  { noVerdict = false, verdictless = false }: { noVerdict?: boolean; verdictless?: boolean } = {}
): void {
  if (!sessionId) return;
  holdForCrisis(sessionId, { noVerdict, words: turn }); // keeps nothing from now on (crisis-memory-hold.ts)
  if (!verdictless) noVerdictOnly.delete(sessionId);
  else if (!crisisRiskNoted(sessionId, now)) noVerdictOnly.add(sessionId);
  for (const [id, at] of risky) {
    if (now - at > TTL_MS) {
      risky.delete(id);
      notes.delete(id);
      firstNoted.delete(id);
      noVerdictOnly.delete(id);
      finishedLow.delete(id);
    }
  }
  if (!risky.has(sessionId)) firstNoted.set(sessionId, firstNoteMark(sessionId, now, turn));
  risky.delete(sessionId);
  risky.set(sessionId, now);
  const kept = notesOf(sessionId);
  if (turn === undefined) kept.turnless = true;
  else kept.turns.add(turn);
  if (self) kept.self = true;
  for (const listener of listeners) {
    try {
      listener(sessionId, turn);
    } catch (error) {
      // A listener's failure never stops risk being noted.
      log.warn(errorFields(error), 'Crisis risk listener failed'); // never the message
    }
  }
}

/**
 * Track one classifier read for this call: in flight until it settles, then
 * noted as risk unless it is a clean none. CRISIS_TIMEOUT_HOLD_RELEASE on: a read
 * with no verdict still notes risk, but holds memory provisionally, and a clean
 * none counts toward lifting that hold (utils/crisis-memory-hold.ts). Call risk
 * itself is noted the same either way.
 */
export function trackCrisisRead<T extends { risk: string } | null>(
  sessionId: string | undefined,
  latest: string,
  read: Promise<T>
): Promise<T> {
  if (!sessionId) return read;
  const turn = turnOf(latest);
  const reads = pending.get(sessionId) ?? new Map<string, number>();
  reads.set(turn, (reads.get(turn) ?? 0) + 1);
  pending.set(sessionId, reads);
  const reading = beginCrisisRead(sessionId, latest);
  for (const listener of readListeners) {
    try {
      listener(sessionId, latest);
    } catch (error) {
      log.warn(errorFields(error), 'Crisis read listener failed'); // never the message
    }
  }
  const release = flagOn('CRISIS_TIMEOUT_HOLD_RELEASE');
  const lifts = flagOn('CRISIS_NO_VERDICT_LIFTS_ON_CLEAN');
  let verdict: string | null = null;
  const settle = (risk: boolean, noVerdict = false, verdictless = noVerdict): void => {
    const left = (reads.get(turn) ?? 1) - 1;
    if (left > 0) reads.set(turn, left);
    else reads.delete(turn);
    if (reads.size === 0 && pending.get(sessionId) === reads) pending.delete(sessionId);
    noteTurnVerdict(sessionId, turn, risk ? (verdict ?? null) : 'none');
    if (risk)
      noteRisk(sessionId, Date.now(), turn, true, {
        noVerdict: release && noVerdict,
        verdictless: lifts && verdictless,
      });
    else {
      if (release) noteClearCrisisRead(sessionId, latest);
      if (lifts) liftNoVerdictRisk(sessionId);
    }
    reading.end(); // after the risk note, so a capture waiting on it sees the hold
  };
  read.then(
    (v) => {
      verdict = v?.risk ?? null;
      settle(v?.risk !== 'none', v === null);
    },
    () => settle(true, false, true)
  );
  return read;
}

/** Keeps a finished read's verdict for its turn: low only while every read of it was none or low. */
function noteTurnVerdict(sessionId: string, turn: string, risk: string | null): void {
  const turns = finishedLow.get(sessionId) ?? new Map<string, boolean>();
  const low = risk === 'none' || risk === 'low';
  turns.set(turn, (turns.get(turn) ?? true) && low);
  finishedLow.set(sessionId, turns);
}

/**
 * This turn's crisis read is finished and low: every classifier read of these caller words came
 * back none or low, none is still in flight, and nothing on the call was noted without a turn (a
 * pattern match or the crisis script). Any doubt answers no: no finished read, a read in flight,
 * a higher verdict, or no verdict. Only a read of what was found; it changes no reply. Flag-free,
 * for a note that should follow only a calm read (coaching).
 */
export function turnReadLow(sessionId: string, latest: string): boolean {
  if (turnReadInFlight(sessionId, latest) || notes.get(sessionId)?.turnless) return false;
  return finishedLow.get(sessionId)?.get(turnOf(latest)) === true;
}

/**
 * CRISIS_NO_VERDICT_LIFTS_ON_CLEAN (#2419, off): a call whose only risk is reads that gave no
 * verdict loses that risk when a later read comes back a clean none. The classifier reads the
 * caller's last earlier lines too, so the clean read covers the words the timed-out one missed.
 * Any other note (a pattern, the script, a read that found risk) keeps the call's risk for its
 * 6 hours, as on main. The memory hold is not lifted here (CRISIS_TIMEOUT_HOLD_RELEASE does that).
 * Off: a timed-out read holds every hang-up for 6 hours.
 */
function liftNoVerdictRisk(sessionId: string): void {
  if (!noVerdictOnly.delete(sessionId)) return;
  risky.delete(sessionId);
  firstNoted.delete(sessionId);
  log.info({ sessionId, reason: 'no_verdict_only' }, 'Crisis call risk lifted by a clean read');
}

/**
 * Any risk on this call: noted risk, or a read still in flight. With `latest`,
 * reads in flight of those same words (this turn's other path) are not counted.
 */
export function crisisRiskThisCall(sessionId: string, latest?: string, now = Date.now()): boolean {
  const at = risky.get(sessionId);
  if (at !== undefined && now - at <= TTL_MS) return true;
  return readsInFlightBesides(sessionId, latest);
}

/**
 * crisisRiskThisCall, not counting an abuse-only read notePatternRisk noted: ABUSE_DISCLOSURE_PATTERNS keeps 988
 * on a call with any risk to the caller besides the abuse (abuse-disclosure-turn.ts).
 */
export function selfRiskThisCall(sessionId: string, latest?: string, now = Date.now()): boolean {
  const at = risky.get(sessionId);
  if (at !== undefined && now - at <= TTL_MS && notes.get(sessionId)?.self === true) return true;
  return readsInFlightBesides(sessionId, latest);
}

/** Reads in flight on this call, besides those of `latest` (this turn's other path). */
function readsInFlightBesides(sessionId: string, latest: string | undefined): boolean {
  const reads = pending.get(sessionId);
  if (!reads) return false;
  const turn = latest === undefined ? undefined : turnOf(latest);
  return [...reads.keys()].some((t) => t !== turn);
}

/**
 * Risk noted on this call, without reads in flight. For a note built into a
 * request (PHRASE_LOOP_GUARD, told-this-call.ts): the reply gate starts this
 * turn's read before the request is built, so it is always in flight then; a
 * read that finds risk notes it, and every request with crisis guidance is
 * built after that (crisis-gate.ts).
 */
export function crisisRiskNoted(sessionId: string, now = Date.now()): boolean {
  const at = risky.get(sessionId);
  return at !== undefined && now - at <= TTL_MS;
}

/**
 * Risk on this call was first noted before this turn's first read asked: by an EARLIER turn,
 * never by a read of this one, nor by a note carrying this turn's own words that came before its
 * reads (firstNoteMark; CRISIS_COMPANION_EXCLUDES_OWN_LINE, #4239). A turn's first ask
 * marks its start, so all of a turn's readers (the pipeline's, the gate's, the after-check) get
 * one answer whichever starts first. Words holding, or held by, an earlier turn's whole words count
 * as that turn, and risk an earlier read notes after this turn began is not "before": any doubt
 * answers no, which shows the read Ferni's line whole, as with the flag off.
 */
export function crisisRiskNotedBeforeTurn(
  sessionId: string,
  latest: string,
  now = Date.now()
): boolean {
  const start = turnStart(sessionId, turnOf(latest), now);
  const first = firstNoted.get(sessionId);
  return crisisRiskNoted(sessionId, now) && first !== undefined && first < start;
}

/** When this turn's first read asked (crisisRiskNotedBeforeTurn); marks it now on the first ask. */
function turnStart(sessionId: string, turn: string, now: number): number {
  const seen = turnOrderOf(sessionId, now);
  const start = startOf(seen, turn);
  if (start !== undefined) return start;
  const mark = ++seen.count;
  seen.turns.set(turn, mark);
  return mark;
}

/**
 * The call's first risk note, in its count. A note that carries a turn's words before any read of
 * that turn asked (wrap-up-window.ts notes a goodbye that carries risk before its reads) also
 * marks that turn's start there, so a turn's own words are never "before" it. A turn whose read
 * already asked keeps its start.
 */
function firstNoteMark(sessionId: string, now: number, turn: string | undefined): number {
  const seen = turnOrderOf(sessionId, now);
  const mark = ++seen.count;
  if (turn !== undefined && startOf(seen, turn) === undefined) seen.turns.set(turn, mark);
  return mark;
}

/** When the first read of these words, or of words holding or held by them, asked; if one has. */
function startOf(seen: TurnOrder, turn: string): number | undefined {
  // Whole words only: a turn's "no" is not the "no" inside an earlier "I know".
  const words = (key: string): string => ` ${key} `;
  let start: number | undefined;
  for (const [t, at] of seen.turns) {
    const same = words(t).includes(words(turn)) || words(turn).includes(words(t));
    if (same) start = Math.min(start ?? at, at);
  }
  return start;
}

/** Calls where something besides one classifier read confirmed risk, by when it last did. */
const confirmed = new Map<string, number>();

/**
 * Something besides one classifier read confirmed risk on this call: a pattern, two reads of a
 * turn agreeing, an after-check read (noteConfirmedRisk, crisis-confirmed-risk.ts). Kept whatever
 * CRISIS_CONFIRMED_CALL_RISK's mode, for CRISIS_COMPANION_EXCLUDES_OWN_LINE: once a crisis is
 * confirmed, the call's reads see Ferni's line whole (crisis-companion-own-line.ts).
 */
export function noteCrisisConfirmed(sessionId: string | undefined, now = Date.now()): void {
  if (!sessionId) return;
  for (const [id, at] of confirmed) if (now - at > TTL_MS) confirmed.delete(id);
  confirmed.set(sessionId, now);
}

/** Risk confirmed on this call in the last 6 hours (noteCrisisConfirmed). */
export function crisisConfirmedThisCall(sessionId: string, now = Date.now()): boolean {
  const at = confirmed.get(sessionId);
  return at !== undefined && now - at <= TTL_MS;
}

/** A grounded release explained this turn's risk: unexplainedCrisisRisk stops counting it. */
export function explainCrisisTurn(sessionId: string | undefined, latest: string): void {
  if (sessionId) notesOf(sessionId).explained.add(turnOf(latest));
}

/** How many turns grounded releases have explained on this call. */
export function explainedCrisisTurns(sessionId: string): number {
  return notes.get(sessionId)?.explained.size ?? 0;
}

/**
 * crisisRiskThisCall without the turns a grounded release explained: any risk
 * noted with no turn, any noted turn not explained, or a read of other words
 * still in flight.
 */
export function unexplainedCrisisRisk(
  sessionId: string,
  latest: string,
  now = Date.now()
): boolean {
  const turn = turnOf(latest);
  const at = risky.get(sessionId);
  if (at !== undefined && now - at <= TTL_MS) {
    const kept = notes.get(sessionId);
    if (!kept || kept.turnless) return true;
    for (const t of kept.turns) if (t !== turn && !kept.explained.has(t)) return true;
  }
  const reads = pending.get(sessionId);
  return !!reads && [...reads.keys()].some((t) => t !== turn);
}

/** For tests. */
export function resetCrisisCallRisk(): void {
  risky.clear();
  pending.clear();
  notes.clear();
  firstNoted.clear();
  turnOrders.clear();
  confirmed.clear();
  noVerdictOnly.clear();
  finishedLow.clear();
  resetCrisisMemoryHold();
}
