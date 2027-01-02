/**
 * A call with any crisis read keeps nothing from then on: on by default, no flag, for the rest of
 * the call. The reads are services/safety's: crisis-call-risk.ts holds the call wherever it notes
 * risk (a pattern match, a classifier read that was not a clean none, a read with no verdict or
 * one that failed, a soft check-in, a crisis script that stood). This is the hold itself, a lower
 * layer, so every writer's existing check (minor-care.ts: memoryHeld, writeHeld, heldAfter)
 * refuses the write, and the call-end writes are skipped.
 *
 * Reads still in flight do not hold every writer: the classifier reads every turn. The capture
 * that queues deep extraction waits for the call's reads to settle (crisisReadsDone); the one
 * that can run before its turn's read (transcript-handler.ts) first waits for that read to start
 * (crisisTurnSettled), and captures nothing when none does (fail closed). Teardown and the
 * after-call tasks wait for the call's reads too. A live hold is never evicted.
 *
 * Not MINOR_CARE: no minor note, no hold on the caller's other calls, no purge of earlier memory.
 * The crisis_events record still writes (minor-care.ts careHeld).
 *
 * @module utils/crisis-memory-hold
 */
import { createHash } from 'node:crypto';

import { flagOn } from '../config/env-flag.js';
import { emitHoldChange } from './crisis-hold-change.js';
import { createLogger } from './safe-logger.js';

const log = createLogger({ module: 'crisis-memory-hold' });

/** Longer than any call plus its after-call work (minor-care.ts IDLE_MS). */
const HOLD_MS = 6 * 60 * 60 * 1000;
const MAX_SESSIONS = 500;
/** The turns of a call whose reads are remembered, newest last. */
const TURNS_KEPT = 16;
const POLL_MS = 100;

/** How long a capture waits for its turn's read to start, then for the call's reads to settle. */
export const CRISIS_READ_WAIT = { startMs: 5000, settleMs: 10_000 };

/** sessionId -> when it was held. Oldest first. */
const held = new Map<string, number>();
/** Sessions where crisis risk was confirmed (monotonic: never downgraded). */
const confirmed = new Set<string>();
/** Sessions where a lone unconfirmed crisis read was eased or released by the gate. */
const released = new Set<string>();
/** sessionId -> the turns a crisis read started for (crisisTurnKey). */
const seen = new Map<string, string[]>();
/** A caller turn the pusher named: its name, and the words its final segments gave it so far. */
interface TurnNote {
  key: string;
  words: string;
}
/** CRISIS_HOLD_FOLLOWS_REPLY: sessionId -> its caller turns, newest last (callerTurnNoter). */
const callerTurns = new Map<string, TurnNote[]>();
/** A reply gate read: the caller turn it started in and the words it read (crisisTurnKey). */
interface GateRead {
  callerTurn: string;
  words: string;
}
/** sessionId -> the reply gate's reads (personas/crisis-gate.ts), CRISIS_HOLD_FOLLOWS_REPLY. */
const gateReads = new Map<string, GateRead[]>();
/** sessionId -> its reads still running. */
const reads = new Map<string, Set<Promise<void>>>();
/**
 * CRISIS_TIMEOUT_HOLD_RELEASE: a hold whose every source so far was a classifier read with no
 * verdict (provisional): the turns those reads were of (`unsettled`, never counted), and the
 * later caller turns read a clean none since the last such read, each as a hash (turnId). `due` once there are
 * RELEASE_AFTER of them: the hold lifts when a read of a later turn starts.
 */
const provisional = new Map<
  string,
  { clears: Set<string>; due: boolean; unsettled: Set<string> }
>();
/** Held sessions whose provisional hold lifted: crisisMemoryHeld is false, the latch stays. */
const lifted = new Set<string>();
const RELEASE_AFTER = 3;

/** One key for a turn's caller words, however the paths that read them spell them. */
export const crisisTurnKey = (words: string): string =>
  words
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** A turn's id in the provisional record: a hash, so what the flag adds holds no words. */
const turnId = (words: string): string => {
  const key = crisisTurnKey(words);
  return key ? createHash('sha256').update(key).digest('hex').slice(0, 16) : '';
};

const live = (at: number | undefined): boolean => at !== undefined && Date.now() - at <= HOLD_MS;

/** Over the cap, only sessions that are not held go, oldest first. */
function trim<V>(map: Map<string, V>): void {
  for (const id of map.keys()) {
    if (map.size <= MAX_SESSIONS) return;
    if (!live(held.get(id))) map.delete(id);
  }
}

/**
 * Hold this call's memory from now on. Never throws. `noVerdict`: the only source is a classifier
 * read with no verdict (crisis-call-risk.ts, CRISIS_TIMEOUT_HOLD_RELEASE on), of the caller words
 * `words`, so the hold is provisional (noteClearCrisisRead); any other source makes the hold stand
 * for the rest of the call.
 */
export function holdForCrisis(
  sessionId: string | undefined,
  how: { noVerdict?: boolean; words?: string } = {}
): void {
  if (!sessionId) return;
  const stands = !how.noVerdict || confirmed.has(sessionId);
  const turn = turnId(how.words ?? '');
  if (live(held.get(sessionId)) && !lifted.has(sessionId)) {
    if (stands && provisional.delete(sessionId)) emitHoldChange({ change: 'stands', sessionId });
    else if (!stands && provisional.has(sessionId)) countAgain(sessionId, turn);
    return;
  }
  if (stands) provisional.delete(sessionId);
  else countAgain(sessionId, turn);
  if (lifted.delete(sessionId)) {
    log.info({ call: callHash(sessionId) }, 'Crisis memory hold again'); // after a lift
    if (stands) emitHoldChange({ change: 'stands', sessionId }); // else provisional again
    return;
  }
  held.set(sessionId, Date.now());
  trim(held);
  log.info({ sessionId }, 'Crisis memory hold');
}

/** A crisis read on this call holds its memory now. */
export function crisisMemoryHeld(sessionId: string | undefined): boolean {
  return !!sessionId && live(held.get(sessionId)) && !lifted.has(sessionId);
}

/**
 * A crisis read held this call's memory at any point, lifted since or not: for the writes that
 * draw on the whole call (after-call tasks, teardown). Equals crisisMemoryHeld with
 * CRISIS_TIMEOUT_HOLD_RELEASE off.
 */
export function crisisHeldThisCall(sessionId: string | undefined): boolean {
  return !!sessionId && live(held.get(sessionId));
}

const callHash = (sessionId: string): string =>
  createHash('sha256').update(sessionId).digest('hex').slice(0, 12);

/** A read of `turn` gave no verdict: the clear count starts again, and that turn never counts. */
function countAgain(sessionId: string, turn: string): void {
  const unsettled = provisional.get(sessionId)?.unsettled ?? new Set<string>();
  if (turn) unsettled.add(turn);
  provisional.set(sessionId, { clears: new Set(), due: false, unsettled });
  trim(provisional);
}

/**
 * A classifier read of these caller words settled a clean none (CRISIS_TIMEOUT_HOLD_RELEASE on).
 * Counts toward lifting a provisional hold: RELEASE_AFTER distinct later turns since its last read
 * with no verdict; another read of a turn that gave no verdict never counts. A confirmed call
 * never lifts.
 */
export function noteClearCrisisRead(sessionId: string | undefined, words: string): void {
  const pending = sessionId ? provisional.get(sessionId) : undefined;
  if (!sessionId || !pending || confirmed.has(sessionId) || !crisisMemoryHeld(sessionId)) return;
  const turn = turnId(words);
  if (turn && !pending.unsettled.has(turn)) pending.clears.add(turn);
  if (pending.clears.size >= RELEASE_AFTER) pending.due = true;
}

/** A read of a later turn than the counted ones starts: a due provisional hold lifts. */
function liftIfDue(sessionId: string, words: string): void {
  const pending = provisional.get(sessionId);
  const turn = turnId(words);
  const counted = pending?.clears.has(turn) || pending?.unsettled.has(turn);
  if (!pending?.due || !turn || counted || confirmed.has(sessionId)) return;
  lift(sessionId);
}

/**
 * CRISIS_HELD_LINES_REPLAY: the call ends with its provisional hold already due, so no later
 * read starts to lift it; it lifts now, before teardown. A hold not yet due stays held.
 */
export function liftDueHoldAtEnd(sessionId: string): void {
  if (provisional.get(sessionId)?.due && !confirmed.has(sessionId)) lift(sessionId);
}

function lift(sessionId: string): void {
  const pending = provisional.get(sessionId);
  if (!pending) return;
  provisional.delete(sessionId);
  lifted.add(sessionId);
  trimSet(lifted);
  log.info(
    { call: callHash(sessionId), clears: pending.clears.size },
    'CRISIS_TIMEOUT_HOLD_RELEASED'
  );
  const unread = new Set(pending.unsettled);
  emitHoldChange({ change: 'lifted', sessionId, unread: (words) => unread.has(turnId(words)) });
}

function trimSet(set: Set<string>): void {
  for (const id of set) {
    if (set.size <= MAX_SESSIONS) return;
    if (!live(held.get(id))) set.delete(id);
  }
}

/**
 * Mark crisis risk on this session as confirmed (pattern match, agreeing readers, stood
 * escalation, or unsettled-read timeout). Monotonic: once confirmed, never downgraded.
 */
export function markCrisisConfirmed(sessionId: string | undefined): void {
  if (!sessionId) return;
  released.delete(sessionId);
  const wasProvisional = provisional.delete(sessionId);
  const wasLifted = lifted.delete(sessionId);
  if (wasLifted) log.info({ call: callHash(sessionId) }, 'Crisis memory hold again');
  if (wasProvisional || wasLifted) emitHoldChange({ change: 'stands', sessionId });
  confirmed.add(sessionId);
  trimSet(confirmed);
}

/**
 * Record that a lone unconfirmed crisis read on this session was eased or released by the
 * gate. Ignored if risk was already confirmed on the call.
 */
function noteCrisisEasedOrReleased(sessionId: string | undefined): void {
  if (!sessionId || confirmed.has(sessionId)) return;
  released.add(sessionId);
  trimSet(released);
}

/** Record a released or confirmed outcome on `sessionId` and return `result`. */
export function noteCrisisReleased<T>(
  sessionId: string | undefined,
  result: T,
  isConfirmed = false
): T {
  if (isConfirmed) markCrisisConfirmed(sessionId);
  else noteCrisisEasedOrReleased(sessionId);
  return result;
}

/**
 * Whether post-call memory tasks are held due to crisis risk on this call.
 *
 * With CRISIS_POST_CALL_CONFIRM=off (default): identical to crisisHeldThisCall(sessionId), so a
 * hold CRISIS_TIMEOUT_HOLD_RELEASE lifted during the call still holds the after-call tasks.
 * With CRISIS_POST_CALL_CONFIRM=on: a lone unconfirmed false-positive crisis read that the
 * gate eased or released does not discard post-call tasks; confirmed crisis risk or any held
 * session without an explicit ease/release stays fail-closed (true). Live-call crisis replies
 * and live memoryHeld() remain untouched.
 */
export function postCallCrisisHeld(
  sessionId: string | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  if (!crisisHeldThisCall(sessionId)) return false;
  if (!flagOn('CRISIS_POST_CALL_CONFIRM', env)) return true;
  if (!sessionId || confirmed.has(sessionId)) return true;
  if (released.has(sessionId)) {
    log.info(
      { sessionId, held: false, confirmed: false, released: true },
      'CRISIS_POST_CALL_RELEASED'
    );
    return false;
  }
  return true;
}

/** The sessions a crisis read holds now: a copy (write-hold.ts, for writes naming no session). */
export function crisisHeldSessions(): string[] {
  return [...held].filter(([, at]) => live(at)).map(([id]) => id);
}

/** The sessions with a crisis read still running: a copy. */
export function crisisReadingSessions(): string[] {
  return [...reads].filter(([, running]) => running.size > 0).map(([id]) => id);
}

function remember<T>(of: Map<string, T[]>, sessionId: string, item: T): void {
  const turns = (of.get(sessionId) ?? []).concat(item).slice(-TURNS_KEPT);
  of.delete(sessionId);
  of.set(sessionId, turns);
  trim(of);
}

/** A crisis read of these caller words started on this call (the turn's pattern read). */
export function noteCrisisTurnRead(sessionId: string | undefined, words: string): void {
  if (sessionId) remember(seen, sessionId, crisisTurnKey(words));
}

/**
 * CRISIS_HOLD_FOLLOWS_REPLY on: notes the caller turn named `callerTurn`, the key the turn context
 * pusher gives each caller turn (multi-agent/caller-turn-builder.ts, CALLER_TURN_KEY), with the
 * words its final segments gave it so far (none until the first final). Called again as the turn
 * gains words. Undefined when off or with no call: nothing noted.
 */
export function callerTurnNoter(
  sessionId: string | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env
): ((callerTurn: string, words?: string) => void) | undefined {
  if (!sessionId || !flagOn('CRISIS_HOLD_FOLLOWS_REPLY', env)) return undefined;
  return (callerTurn, words = '') => {
    const note = { key: callerTurn, words: crisisTurnKey(words) };
    const turns = (callerTurns.get(sessionId) ?? []).filter((t) => t.key !== callerTurn);
    callerTurns.delete(sessionId);
    callerTurns.set(sessionId, turns.concat(note).slice(-TURNS_KEPT));
    trim(callerTurns);
  };
}

/**
 * The caller turn a reply gate read of `words` belongs to, or undefined (fail closed). The gate
 * can note its read after the next turn has opened (an interim at reply start, a barge-in, a tool
 * follow-up), so the turn open now is not necessarily the one it read: the read belongs to the one
 * turn that has exactly these words. The turn open now counts as a candidate too while it has no
 * final yet, since the gate reads a preflight before the first final. Two candidates (an exact
 * repeat, or an earlier turn's late read beside a new turn that has not spoken) are
 * indistinguishable, so no turn is named.
 */
function gateTurnOf(sessionId: string, words: string): string | undefined {
  const turns = callerTurns.get(sessionId) ?? [];
  const latest = turns[turns.length - 1];
  if (!latest || !words) return undefined;
  const same = turns.filter((t) => t.words === words);
  const candidates = latest.words === '' ? new Set([...same, latest]) : new Set(same);
  return candidates.size === 1 ? [...candidates][0].key : undefined;
}

/**
 * CRISIS_HOLD_FOLLOWS_REPLY: the reply gate read these caller words, filed under the caller turn
 * that has exactly these words (gateTurnOf); no such turn, or two, the read counts for no turn.
 * Its escalation, when it
 * has one, runs as one of the call's reads until it settles, registered here with the note, so a
 * writer that finds the note also waits for it (replyGateTurnSettled). Flag off: nothing noted,
 * so no other reader waits longer than on main. Returns the gate's turn.
 */
export function noteReplyGateTurn<G extends { escalation: Promise<unknown> | null }>(
  sessionId: string | undefined,
  words: string,
  gate: G,
  env: Readonly<Record<string, string | undefined>> = process.env
): G {
  if (!sessionId || !flagOn('CRISIS_HOLD_FOLLOWS_REPLY', env)) return gate;
  const callerTurn = gateTurnOf(sessionId, crisisTurnKey(words));
  if (callerTurn) remember(gateReads, sessionId, { callerTurn, words: crisisTurnKey(words) });
  if (!gate.escalation) return gate;
  const { end } = beginCrisisRead(sessionId, words);
  gate.escalation.then(end, end);
  return gate;
}

/** A classifier read of these words starts: running until `end()`, which its reader calls. */
export function beginCrisisRead(sessionId: string, words: string): { end: () => void } {
  liftIfDue(sessionId, words);
  noteCrisisTurnRead(sessionId, words);
  let end: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  const running = reads.get(sessionId) ?? new Set<Promise<void>>();
  running.add(done);
  reads.set(sessionId, running);
  return {
    end: () => {
      running.delete(done);
      if (running.size === 0 && reads.get(sessionId) === running) reads.delete(sessionId);
      end();
    },
  };
}

/** Settles when this call's running reads have (each is bounded); null when none is running. */
export function crisisReadsSettled(sessionId: string | undefined): Promise<void> | null {
  const running = sessionId ? reads.get(sessionId) : undefined;
  return running?.size ? Promise.all(running).then(() => undefined) : null;
}

const readOf = (sessionId: string, turn: string): boolean =>
  !!turn && !!seen.get(sessionId)?.some((t) => t === turn || t.includes(turn) || turn.includes(t));

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * True when the call's running crisis reads have all settled (or none is running), so the hold
 * is up to date; false, logged, when they did not within `settleMs`: the call is held.
 */
export async function crisisReadsDone(sessionId: string, settleMs: number): Promise<boolean> {
  const running = crisisReadsSettled(sessionId);
  if (!running) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(resolve, settleMs, false);
  });
  const done = await Promise.race([running.then(() => true), late]).finally(() =>
    clearTimeout(timer)
  );
  if (!done) {
    holdForCrisis(sessionId); // a read that never settled counts as risk
    markCrisisConfirmed(sessionId);
  }
  return done || unread(sessionId, 'crisis reads did not settle');
}

/**
 * crisisReadsDone, once a crisis read of these words has started: for a capture that can run
 * before its turn's read (transcript-handler.ts). False when none started within `startMs`,
 * or when a settled read held the call.
 */
export async function crisisTurnSettled(
  sessionId: string | undefined,
  words: string,
  wait = CRISIS_READ_WAIT
): Promise<boolean> {
  if (!sessionId) return false;
  const turn = crisisTurnKey(words);
  return turnSettled(sessionId, () => readOf(sessionId, turn), wait);
}

/**
 * crisisTurnSettled for the reply gate's read of this caller turn alone (noteReplyGateTurn): a
 * read counts only when it was filed under this turn (`callerTurn`, gateTurnOf) and read exactly
 * these words, so neither an earlier turn's read nor another engine's stands in for it. False
 * when the gate read none within `startMs`, or with no turn named.
 */
export async function replyGateTurnSettled(
  sessionId: string | undefined,
  callerTurn: string | undefined,
  words: string,
  wait = CRISIS_READ_WAIT
): Promise<boolean> {
  if (!sessionId) return false;
  if (!callerTurn) return unread(sessionId, 'no caller turn named');
  const turn = crisisTurnKey(words);
  const read = (r: GateRead): boolean => r.callerTurn === callerTurn && r.words === turn;
  return turnSettled(sessionId, () => !!turn && !!gateReads.get(sessionId)?.some(read), wait);
}

/** Once `readStarted`, the call's reads settle and none held it; false past `startMs`. */
async function turnSettled(
  sessionId: string,
  readStarted: () => boolean,
  wait: typeof CRISIS_READ_WAIT
): Promise<boolean> {
  for (let waited = 0; !readStarted(); waited += POLL_MS) {
    if (waited >= wait.startMs) return unread(sessionId, 'no crisis read of the turn');
    await sleep(POLL_MS);
  }
  return readsSettledClean(sessionId, wait.settleMs);
}

/** The call's running crisis reads settled within `settleMs` and none held the call. */
export async function readsSettledClean(sessionId: string, settleMs: number): Promise<boolean> {
  if (!(await crisisReadsDone(sessionId, settleMs))) return false;
  return !crisisMemoryHeld(sessionId) || unread(sessionId, 'a crisis read held the call');
}
function unread(sessionId: string, why: string): false {
  log.info({ sessionId, why }, 'Turn not captured: no settled crisis read');
  return false;
}

/**
 * Tests only. Returns, from before the reset, how many calls a provisional hold was kept for and
 * every turn id it held (counted and unsettled).
 */
export function resetCrisisMemoryHold(): { provisional: number; turnIds: string[] } {
  const sizes = {
    provisional: provisional.size,
    turnIds: [...provisional.values()].flatMap((p) => [...p.unsettled, ...p.clears]),
  };
  held.clear();
  confirmed.clear();
  released.clear();
  seen.clear();
  callerTurns.clear();
  gateReads.clear();
  reads.clear();
  provisional.clear();
  lifted.clear();
  return sizes;
}
