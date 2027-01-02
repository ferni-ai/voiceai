import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that by design never change a reply: they act on what is captured or kept.
 * A crisis-lane module reads them, so the census counts them, yet the six readers and SHOWN_ON
 * cannot see them. This home is open only to flags whose named row proves, on a crisis-guided
 * turn and a held turn, that the reply is unchanged AND nothing the caller said is kept with the
 * flag on. What may be added holds no words: a safety record (flags, severity, times, ids), kept
 * by the owner's rule (2026-11-11), or only a time with its expiry where no record is kept (a
 * held caller, a crisis about someone else). Both halves matter: the home exists for memory, not
 * replies. The reply grid (crisis-reply-never-lower.test.ts) also runs each of these the gate
 * reads on every call it places, and fails if any reply moves.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks only that each named file exists and
 * holds each title as an it() or test() call. What a row asserts is a reviewer's check.
 */
export const MEMORY_ONLY: Readonly<Record<string, MemoryOnlyRow>> = {
  // A gate crisis starts the proactive quiet window. The caller's own crisis: a wordless crisis
  // record. A held caller, or a crisis about someone else: only a quietUntil time (and its
  // expireAt) on minor_care_holds. The crisis turn's reply, and the crisis note on later turns and
  // calls, are unchanged. What reads the record only holds back, for CRISIS_QUIET_DAYS: proactive
  // sends and, on later calls, the pondered opener, the greeting's date line, the call sheet's
  // recentCrisis and the remembered-call card (readRecentCrisis, holdsContent). Nothing adds crisis words.
  CRISIS_QUIET_FROM_GATE: {
    file: 'src/services/outreach/proactive-channels/__tests__/crisis-gate-quiet-path.test.ts',
    rows: [
      'on a crisis-guided turn and a held turn, Ferni says what it says with the flag off',
      "what it keeps holds none of the caller's words, on a guided turn and a held turn",
    ],
  },
  // A text or email that got the crisis reply keeps the call's own wordless crisis record (#6563),
  // so the next call's crisis check-in and the texts' quiet period know of it. A held texter: only
  // a quiet time. It runs once the reply is decided, so the text's reply is the same off and on.
  CRISIS_TYPED_RECORD: {
    file: 'src/api/__tests__/outreach-sms-crisis-record.test.ts',
    rows: [
      'on a crisis-guided turn and a held turn, Ferni says what it says with the flag off',
      "what it keeps holds none of the caller's words, on a guided turn and a held turn",
    ],
  },
  // Each crisis script adds one to a monthly tally per surface and line (crisis_referral_counts,
  // #6495): counters and a time only, no words, no user or session id. Held callers count too.
  CRISIS_REFERRAL_COUNT: {
    file: 'src/agents/safety/__tests__/crisis-referral-count-path.test.ts',
    rows: [
      'on a crisis-guided turn and a held turn, Ferni says what it says with the flag off',
      "what it keeps holds none of the caller's words, on a guided turn and a held turn",
    ],
  },
  TURN_PATH_SINGLE_CAPTURE: {
    file: 'src/agents/voice-agent/__tests__/turn-path-single-capture.test.ts',
    rows: [
      'crisis-guided turn, turn path attached: flag on captures nothing, the handler acts the same on and off',
      'crisis read pending (reply held), turn path attached: flag on captures nothing, the handler acts the same on and off',
    ],
  },
  // A dropped call's turns go back only when none of its caller lines reads as risk; a held
  // caller's are never read. Crisis half: the first two rows. Held half: the rest.
  RESUME_AFTER_DROP: {
    file: 'src/agents/multi-agent/__tests__/resume-after-drop-held.test.ts',
    rows: [
      'RESUME_AFTER_DROP: a call that dropped right after a crisis line opens exactly as with the flag off',
      'RESUME_AFTER_DROP: a risk read that throws resumes nothing',
      "a held call's pre-hold turns are not resumed on another pod (no endedAt)",
      'a caller held in this process (another live session of theirs) gets no resume',
      'a new call already held when it starts never looks',
      'a new call held while the lookup ran: the found turns are not put back',
    ],
  },
  // The same for the app call a "call me" moved to the phone.
  CALL_ME_MOVES_TO_PHONE: {
    file: 'src/agents/multi-agent/__tests__/resume-after-drop-held.test.ts',
    rows: [
      'CALL_ME_MOVES_TO_PHONE: an app call with a crisis line opens the phone call exactly as with the flag off',
      'CALL_ME_MOVES_TO_PHONE: a risk read that throws carries nothing over',
      'a held app call: nothing is read or restored, and no moved note',
      'a phone call already held: nothing is read',
      'a phone call held while the turns were read: none go back',
    ],
  },
  // Takes the caller's recalled memories out of what a crisis reply's request reads: a crisis
  // turn's background note is built without them, and every crisis-guided request, or request on
  // a call with risk noted, gets the note without them. It only removes words: the guidance, the
  // override and every other note are the flag off's, and nothing is kept. The grid's calls carry
  // no recalled memory, so no reply there moves.
  CRISIS_NO_MEMORY_RECALL: {
    file: 'src/agents/voice-agent/__tests__/crisis-no-memory-recall.test.ts',
    rows: [
      'crisis-guided turn, flag on: no recalled memory reaches the model, every other word as with the flag off',
      'crisis read pending (reply held), flag on: the guided re-ask carries no recalled memory, every other word as with the flag off',
    ],
  },
  CRISIS_POST_CALL_CONFIRM: {
    file: 'src/services/session/__tests__/after-call-crisis-tiered-hold.test.ts',
    rows: [
      'flag off (default): eased lone crisis hold still skips post-call tasks (legacy parity)',
      'flag on: eased/released lone false-988 allows post-call tasks while live memoryHeld stays true',
      'flag on: confirmed crisis (pattern risk) stays held and is monotonic even if later eased',
      'flag on: unconfirmed crisis hold without ease/release fails closed and MINOR_CARE always holds',
    ],
  },
  LIFE_LEDGER_DRAIN: {
    file: 'src/agents/voice-agent/__tests__/agent-reply-recorder-drain.test.ts',
    rows: [
      'flag on: lazily binds late-resolved memberId and drains life-ledger flush via after-call-tasks',
      'flag on: stores nothing on crisis-held or MINOR_CARE-held calls',
    ],
  },
  LIFE_OUTCOME_LEDGER: {
    file: 'src/services/outcomes/__tests__/after-call-outcome.test.ts',
    rows: [
      'fails closed when flag is off, user is unconsented, minor-held, or crisis occurred',
      'suppresses prompt when crisis or back-to-back call is active',
    ],
  },
  // Logs where the fast lane would send a turn (TURN_RECEIPT prompt.laneShadow); only the receipt
  // builder reads it. Crisis half: the first three rows. Held half: the fourth. Reply unchanged:
  // the last (the request the model gets is left as it came, flag on or off).
  FAST_LANE_SHADOW: {
    file: 'src/agents/shared/__tests__/turn-receipt-lane-shadow.test.ts',
    rows: [
      "a crisis-marked request, then the call's later unmarked chat turn: both null",
      'a crisis-held call: null, and still null after the hold itself is gone',
      'a crisis read still running: null (its verdict could hold the call)',
      'a caller who sounds under 18: null, even read with MINOR_CARE off',
      'the flag on leaves the request the model gets as it came: an open call logs, a guided one is quiet',
    ],
  },
  // An outbound call confirmed before a crisis line never dials later (crisis-dial-hold.ts). It
  // touches no reply: the cancel runs after the risk note returns. What it writes is a user
  // cancel's two fields, with no crisis words and no reason.
  CRISIS_DIAL_HOLD: {
    file: 'src/services/outreach/__tests__/crisis-dial-hold.test.ts',
    rows: [
      'the risk note returns before the cancel writes: the turn never waits on it',
      "the cancel writes only a user cancel's status and time: nothing of the line, no reason",
    ],
  },
  // The voice turn handler's memory writers also hold on a turn only the reply gate read as a
  // crisis, or whose gate read did not settle (fail closed). The gate only notes that it read the
  // turn, so the reply is unchanged; the flag only ever keeps less.
  CRISIS_HOLD_FOLLOWS_REPLY: {
    file: 'src/agents/voice-agent/__tests__/turn-handler-crisis-hold-follows-reply.test.ts',
    rows: [
      'on a crisis-guided turn and a held turn, the reply gate decides as with the flag off',
      "what the handler keeps holds none of the caller's words, on a guided turn and a held turn",
    ],
  },
  // A run of the turn handler holding only part of its caller turn's words skips its writers; the
  // run with the whole words writes, under the same crisis hold as with the flag off. It never
  // reaches a reply, and it only ever keeps less.
  TURN_WRITES_ONCE: {
    file: 'src/agents/shared/__tests__/caller-turn-writes.test.ts',
    rows: [
      'on a crisis-guided turn and a held turn, the turn read is the same as with the flag off',
      "on a crisis-guided turn and a held turn, no writer keeps the caller's words with the flag on",
    ],
  },
  // One spoken check-in before a quiet multi-agent call's idle end (phases/idle-checkin.ts). It
  // makes no reply and keeps nothing; on a call with any crisis signal, a read still holding the
  // reply included, it says nothing and the call ends as with the flag off.
  IDLE_END_CHECKIN: {
    file: 'src/agents/voice-agent/phases/__tests__/idle-checkin.test.ts',
    rows: [
      'on a crisis-guided call and a call whose crisis read still holds the reply, it says nothing and ends on the same tick as main',
      "what it keeps holds none of the caller's words: one IDLE_CHECKIN line, the call id and the outcome",
    ],
  },
  // A call's memory hold whose only sources were classifier reads with no verdict lifts after three
  // later clear reads (utils/crisis-memory-hold.ts). It frees only the in-call short-term record:
  // no reader of the gate's decision, call risk, 988 or transfer reads it, stored writers, shared
  // vision and the after-call tasks stay held for the call, and any real read holds it again. It
  // adds no record; the turns it counts are kept as hashes, in memory, for the call.
  CRISIS_TIMEOUT_HOLD_RELEASE: {
    file: 'src/services/safety/__tests__/crisis-timeout-hold-release.test.ts',
    rows: [
      'on a crisis-guided turn and a held turn, the reply is what it is with the flag off',
      "what is kept holds none of the caller's words, on a guided turn and a held turn",
    ],
  },
  // When a provisional hold lifts (CRISIS_TIMEOUT_HOLD_RELEASE), writers hear it and get a clear
  // check for each line the hold dropped: only lines whose reads were a clean none, or a line that
  // gave no verdict and holds no risk words whose fresh read says none. A hold already due at
  // call end lifts before teardown. It changes no reply; guided and held lines never clear.
  CRISIS_HELD_LINES_REPLAY: {
    file: 'src/services/safety/__tests__/crisis-held-lines-replay.test.ts',
    rows: [
      'on a crisis-guided turn and a held turn, the reply is what it is with the flag off',
      "what is kept holds none of the caller's words, on a guided turn and a held turn",
    ],
  },
  // Owner-only shared vision frames (live-vision-context.ts): clears buffered frames and latches
  // sticky suppression on crisis turns or call-level crisis holds so no frame is kept or attached.
  LIVE_VISION_CONTEXT: {
    file: 'src/agents/multi-agent/__tests__/frontier-multimodal-continuity-v4.test.ts',
    rows: [
      'E2E 2: real-time shared vision rejects guest frames, deduplicates, and attaches ImageContent into ChatContext',
    ],
  },
  // A caller line said while a safety read holds the call waits for that read's answer before it
  // is saved or dropped (session/turn-saver.ts). No reply reads it and the turn never waits on
  // it; a call or caller held when the read ends keeps nothing, crisis or not.
  SAVE_TURNS_AFTER_READS: {
    file: 'src/services/session/__tests__/turn-saver.test.ts',
    rows: [
      'a crisis-held call saves nothing, and the turn never waits on a line that does',
      'is dropped when a crisis read holds the call meanwhile',
      'is dropped when the read holds the call',
    ],
  },
};

export default MEMORY_ONLY;
