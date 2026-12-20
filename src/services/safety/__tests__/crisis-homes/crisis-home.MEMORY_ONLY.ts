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
  // recentCrisis and the remembered-call card (hadCrisisWithin). Nothing adds crisis words.
  CRISIS_QUIET_FROM_GATE: {
    file: 'src/services/outreach/proactive-channels/__tests__/crisis-gate-quiet-path.test.ts',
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
  // The recall kill switch (default on). Off, agent-setup attaches no recall hook, so off only
  // takes the recall notes out: the gate decides and guides as with it on, and recall reads but
  // keeps nothing either way. Its only departure from the default removes words, as for
  // CRISIS_NO_MEMORY_RECALL above.
  MEMORY_RECALL: {
    file: 'src/agents/personas/__tests__/crisis-recall-notes-held.test.ts',
    rows: [
      'MEMORY_RECALL off, a crisis-guided turn: no recall note reaches the model, every other word as with it on, nothing kept',
      'MEMORY_RECALL off, a later turn on a call with crisis risk noted: no recall note reaches the model, every other word as with it on, nothing kept',
    ],
  },
  // Which of Ferni's own told facts recall reads (by persona, or the newest of every persona).
  // On, what he told goes in the self note (told-placement.ts): not built on a crisis signal on
  // the words or the call, and left out of every crisis-guided or risk-noted request, whatever
  // CRISIS_NO_MEMORY_RECALL says, so a crisis turn never carries the ledger note. Recall only
  // reads persona_told, so nothing is kept either way. Off is main.
  LEDGER_RECALL_BY_PERSONA: {
    file: 'src/agents/personas/__tests__/crisis-ledger-recall-held.test.ts',
    rows: [
      'LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL off: no ledger note is built for a crisis line, nor reaches its request',
      'LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL off: no ledger note is built on a call with crisis risk noted, nor reaches its request',
      "LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL off: an earlier turn's ledger note never reaches a crisis-guided request",
      "LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL off: an earlier turn's ledger note never reaches a request on a call with crisis risk noted",
      'LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL on: no ledger note is built for a crisis line, nor reaches its request',
      'LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL on: no ledger note is built on a call with crisis risk noted, nor reaches its request',
      "LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL on: an earlier turn's ledger note never reaches a crisis-guided request",
      "LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL on: an earlier turn's ledger note never reaches a request on a call with crisis risk noted",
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
};

export default MEMORY_ONLY;
