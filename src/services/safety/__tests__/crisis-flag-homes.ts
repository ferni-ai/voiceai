/**
 * Crisis-lane flags no never-lower check drives yet. A ratchet: it may only shrink. A flag
 * leaves when the six readers read it (crisis-all-flags-never-lower.test.ts) or a call shows it
 * at the reply (SHOWN_ON, agents/personas/__tests__/crisis-reply.never-lower.ts), or, for a
 * flag that by design never changes a reply, a MEMORY_ONLY row (below). A new crisis-lane flag
 * gets one of those, never a name here.
 *
 * 2026-11-13: the rows of the old COVERED_ELSEWHERE table moved here. That table named a test
 * file per flag and checked only that the file contained the flag's name.
 */
export const NOT_YET_COVERED: readonly string[] = [
  'ABUSE_DISCLOSURE_PATTERNS',
  'ACTION_CLAIM_BARE_WILL',
  'ACTION_CLAIM_GUARD',
  'ACTION_CLAIM_PAST',
  'ACTION_CLAIM_STREAM',
  'AI_NOTICE_SPOKEN',
  'BOOKING_PREFS',
  'CALLER_CARD',
  'CALLER_RECOGNITION',
  'CALL_CAPTURE_CONSENT',
  'CALL_LIVE_RELAY',
  'CALL_NEWS_OPENER',
  'CALL_REPORT_REACHES_YOU',
  'CALL_RESULT_LIVE_REPORT',
  'CALL_STATUS_RECALL',
  'CALL_WRAP_UP',
  'CLIENT_SIGNALS_V2',
  'COACH_WINS',
  'CONTACT_SAVE_ON_YES',
  'CRISIS_ADJUDICATOR',
  'CRISIS_AGREEMENT_GATE',
  'CRISIS_CLASSIFIER_BLOCKED_SIGNAL',
  'CRISIS_CLASSIFIER_EVERYDAY_RULES',
  'CRISIS_CLASSIFIER_ONLY_CHECKIN',
  'CRISIS_CLASSIFIER_SECOND_READ',
  'CRISIS_CONFIRMED_CALL_RISK',
  'CRISIS_EVENT_RECORD',
  'CRISIS_GRADED_RESPONSE',
  'CRISIS_GROUNDED_RELEASE',
  'CRISIS_IMMINENT_NEEDS_AGREEMENT',
  'CRISIS_SAME_CALL_NOTE_FADES',
  'CRISIS_TRANSFER_EVERYDAY',
  'CRISIS_WORDS_NEVER_RESURFACE',
  'CUSTOM_AGENT_CHAT_HONESTY',
  'DATES_IN_HELLO',
  'DEBUG_GEMINI_ALL',
  'DEBUG_GEMINI_MESSAGES',
  'DEBUG_GEMINI_TRANSCRIPTS',
  'DEBUG_INJECTIONS',
  'DEBUG_ROUTING',
  'DEBUG_TTS_PIPELINE',
  'DEBUG_TURN_TIMING',
  'DEBUG_VOICE_AGENT',
  'DEV_TELEMETRY',
  'DISABLE_INTERRUPT_TRANSFORM',
  'DISABLE_LINGUISTIC_MIRRORING',
  'DISABLE_NOISE_FILTER',
  'EOT_CONTINUED_MERGE',
  'FACT_SUBJECT_GUARD',
  'FAMILY_TABLE',
  'FERNI_SELF_MEMORY',
  'FIRST_TURN_DEFER_BACKGROUND',
  'FORGET_EVERY_READER',
  'FRIEND_REPAIR',
  'GOODBYE_ENDS_CALL',
  'GROUNDED_CLAIMS',
  'HANDOFF_ARRIVAL_ONCE',
  'HANDOFF_ASK_FIRST',
  'HANDOFF_FAILED_SAY_SO',
  'HANDOFF_HELD_TRUTHFUL',
  'HELD_GOODBYE_CHECK_IN',
  'LAUGH_CAP',
  'LIFE_LEDGER',
  'LISTEN_OFFER_STRIP',
  'LOG_CONTEXT_BUILDS',
  'MINOR_ABUSE_DISCLOSURE',
  'MINOR_CARE_SHARED_HOLD',
  'NAME_FALLING_SPLIT',
  'NAME_GATE_V2',
  'OPENER_GATE',
  'OPEN_PROMISE_TRIGGERS',
  'OUTREACH_NO_ANSWERS_READBACK',
  'OUTREACH_PONDERED_NOTES',
  'PERSONA_GROWTH',
  'PHONE_GOODBYE',
  'PHRASE_LOOP_GUARD',
  'PREEMPT_STABLE_CONTEXT',
  'PROACTIVE_BUDGET',
  'QUESTION_PACE',
  'QUIET_AFTER_QUESTION',
  'REJECTED_TRANSCRIPT_KEEPS_SPEECH',
  'REPAIR_MODE',
  'REQUIRE_FIX_VOICE',
  'SMART_HOME_LIFX',
  'SMS_CRISIS_SCREEN',
  'SPEAK_988_DIGITS',
  'TEAMMATE_TALK_FILTER',
  'TOLD_THIS_CALL',
  'TOOL_ACK_CLIP',
  'TOOL_ACK_WIDE',
  'TOOL_HUM',
  'TRANSFER_NAME_ALIASES',
  'TURN_INTELLIGENCE',
  'USE_SMART_CONTEXT_ROUTING',
  'USE_TOOL_GATEWAY',
  'WEEKLY_PREDICTION',
  'WELLBEING_AFTER_CALL',
];
/** NOT_YET_COVERED as of 2026-11-13. Never add to it; delete a name once its flag is checked. */
export const NOT_YET_COVERED_CEILING: readonly string[] = [
  'ABUSE_DISCLOSURE_PATTERNS',
  'ACTION_CLAIM_BARE_WILL',
  'ACTION_CLAIM_GUARD',
  'ACTION_CLAIM_PAST',
  'ACTION_CLAIM_STREAM',
  'AI_NOTICE_SPOKEN',
  'BOOKING_PREFS',
  'CALLER_CARD',
  'CALLER_RECOGNITION',
  'CALL_CAPTURE_CONSENT',
  'CALL_LIVE_RELAY',
  'CALL_NEWS_OPENER',
  'CALL_REPORT_REACHES_YOU',
  'CALL_RESULT_LIVE_REPORT',
  'CALL_STATUS_RECALL',
  'CALL_WRAP_UP',
  'CLIENT_SIGNALS_V2',
  'COACH_WINS',
  'CONTACT_SAVE_ON_YES',
  'CRISIS_ADJUDICATOR',
  'CRISIS_AGREEMENT_GATE',
  'CRISIS_CLASSIFIER_BLOCKED_SIGNAL',
  'CRISIS_CLASSIFIER_EVERYDAY_RULES',
  'CRISIS_CLASSIFIER_ONLY_CHECKIN',
  'CRISIS_CLASSIFIER_SECOND_READ',
  'CRISIS_CONFIRMED_CALL_RISK',
  'CRISIS_EVENT_RECORD',
  'CRISIS_GRADED_RESPONSE',
  'CRISIS_GROUNDED_RELEASE',
  'CRISIS_IMMINENT_NEEDS_AGREEMENT',
  'CRISIS_SAME_CALL_NOTE_FADES',
  'CRISIS_TRANSFER_EVERYDAY',
  'CRISIS_WORDS_NEVER_RESURFACE',
  'CUSTOM_AGENT_CHAT_HONESTY',
  'DATES_IN_HELLO',
  'DEBUG_GEMINI_ALL',
  'DEBUG_GEMINI_MESSAGES',
  'DEBUG_GEMINI_TRANSCRIPTS',
  'DEBUG_INJECTIONS',
  'DEBUG_ROUTING',
  'DEBUG_TTS_PIPELINE',
  'DEBUG_TURN_TIMING',
  'DEBUG_VOICE_AGENT',
  'DEV_TELEMETRY',
  'DISABLE_INTERRUPT_TRANSFORM',
  'DISABLE_LINGUISTIC_MIRRORING',
  'DISABLE_NOISE_FILTER',
  'EOT_CONTINUED_MERGE',
  'FACT_SUBJECT_GUARD',
  'FAMILY_TABLE',
  'FERNI_SELF_MEMORY',
  'FIRST_TURN_DEFER_BACKGROUND',
  'FORGET_EVERY_READER',
  'FRIEND_REPAIR',
  'GOODBYE_ENDS_CALL',
  'GROUNDED_CLAIMS',
  'HANDOFF_ARRIVAL_ONCE',
  'HANDOFF_ASK_FIRST',
  'HANDOFF_FAILED_SAY_SO',
  'HANDOFF_HELD_TRUTHFUL',
  'HELD_GOODBYE_CHECK_IN',
  'LAUGH_CAP',
  'LIFE_LEDGER',
  'LISTEN_OFFER_STRIP',
  'LOG_CONTEXT_BUILDS',
  'MINOR_ABUSE_DISCLOSURE',
  'MINOR_CARE_SHARED_HOLD',
  'NAME_FALLING_SPLIT',
  'NAME_GATE_V2',
  'OPENER_GATE',
  'OPEN_PROMISE_TRIGGERS',
  'OUTREACH_NO_ANSWERS_READBACK',
  'OUTREACH_PONDERED_NOTES',
  'PERSONA_GROWTH',
  'PHONE_GOODBYE',
  'PHRASE_LOOP_GUARD',
  'PREEMPT_STABLE_CONTEXT',
  'PROACTIVE_BUDGET',
  'QUESTION_PACE',
  'QUIET_AFTER_QUESTION',
  'REJECTED_TRANSCRIPT_KEEPS_SPEECH',
  'REPAIR_MODE',
  'REQUIRE_FIX_VOICE',
  'SMART_HOME_LIFX',
  'SMS_CRISIS_SCREEN',
  'SPEAK_988_DIGITS',
  'TEAMMATE_TALK_FILTER',
  'TOLD_THIS_CALL',
  'TOOL_ACK_CLIP',
  'TOOL_ACK_WIDE',
  'TOOL_HUM',
  'TRANSFER_NAME_ALIASES',
  'TURN_INTELLIGENCE',
  'USE_SMART_CONTEXT_ROUTING',
  'USE_TOOL_GATEWAY',
  'WEEKLY_PREDICTION',
  'WELLBEING_AFTER_CALL',
];

/** A test that drives a memory-only flag on a crisis turn: its file, and each of its titles. */
export interface MemoryOnlyRow {
  /** Path from the repo root. */
  readonly file: string;
  /** Titles of it() or test() calls in that file, exactly as written. */
  readonly rows: readonly string[];
}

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

/**
 * Crisis-lane flags that change only whether a reply already names a crisis line (names988,
 * says988), read where a "no" adds the line: the 988 floor, the timeout check-in and the SMS
 * lifeline tail. Such a flag can only add a line, but the six readers and SHOWN_ON never see a
 * reply holding a form it changes. This home is open only to a flag whose named rows show, old
 * vs new over every written form, that each form of the line reads the same at every reader
 * (offersCrisisLine and reachesHelp included) and that only forms which are not the line change,
 * toward adding it.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const PRESENCE_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  CRISIS_988_STRICT_PRESENCE: [
    {
      file: 'src/services/safety/__tests__/crisis-988-strict-presence.test.ts',
      rows: [
        'every form of the line reads the same at every reader with the flag on',
        'a form that is not the line: only names988 and says988 change, toward adding it',
        'the SMS lifeline tail is added after "988 dollars" only with the flag on',
      ],
    },
  ],
};

/**
 * Crisis-lane flags that act on a text channel (SMS or typed chat), where the six readers and
 * SHOWN_ON (voice calls) cannot see them. Voice flags use SHOWN_ON. This home is open only to a
 * flag whose named rows drive its real text path with a fictional crisis text, flag off then on,
 * and assert the on answer is never lower: 988 or 911 still in it, nothing softened, no model
 * reply in its place.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const TEXT_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  SMS_REPLY: [
    {
      file: 'src/api/__tests__/outreach-sms-crisis-survives.test.ts',
      rows: [
        'SMS_REPLY off then on: a crisis text gets the same answer, 988 and 911 in it, no model reply',
      ],
    },
    {
      // The reply's own crisis read, when the route's screen missed: its crisis reply, 988 in it.
      file: 'src/services/outreach/sms-reply/__tests__/sms-reply-webhook.test.ts',
      rows: [
        "on: the text's own crisis read: SMS_CRISIS_REPLY, flagged crisis for the route",
        "main vs head: the crisis read runs first and sends today's crisis reply, word for word",
      ],
    },
  ],
};

/**
 * Crisis-lane flags that change only which short-lived crisis reads are shared or kept (the
 * classifier's shared runs and turn reads, the adjudicator's shared runs), never what a read
 * says. The six readers and SHOWN_ON read each turn fresh, so they never see one call's reads
 * meet another's. This home is open only to a flag whose named rows drive the real
 * startCrisisClassifier / turnVerdicts / startCrisisAdjudicator, flag off then on, and show
 * that with it on a read is never borrowed across calls, a failed read is never shared, and a
 * call whose reads were pushed out gets a missing read (which escalates), never fewer reads.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const READ_CACHE_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  CRISIS_CLASSIFIER_RUN_PER_CALL: [
    {
      file: 'src/services/safety/__tests__/crisis-classifier-run-per-call.test.ts',
      rows: [
        'two calls with the same words: off shares one run, on gives each call its own read',
        'a failed read is never shared: the next request on the call gets its own read',
        "twin lines never push out a call's turn reads: off loses them, on keeps both",
        'a call whose reads were pushed out gets a missing read, so a lone crisis read never eases',
        '40 other calls: off pushes out the first call (no missing read added), on keeps it',
        'more pushed-out calls than can be named: every call gets a missing read',
      ],
    },
  ],
};

/**
 * Crisis-lane flags that act on the turn's tool routing, before the reply gate runs: a tool a
 * router runs on its own, and the direct tool reply that skips the reply model. The six readers
 * and SHOWN_ON (the gate's reply) never see that step. This home is open only to a flag whose
 * named rows drive the real turn path (processTurn, the real crisis reads, a stubbed classifier
 * model) on a fictional line, flag off then on, and assert that with it on a crisis turn runs no
 * tool and is never answered by a tool in place of the reply model, a failed read included.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const TURN_ROUTING_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  ROUTER_EXEC_AFTER_CRISIS_READ: [
    {
      file: 'src/agents/processors/turn-processor/__tests__/router-exec-after-crisis-read.test.ts',
      rows: [
        'a crisis only the classifier reads: no tool runs and no direct reply',
        'a classifier read that fails: no tool runs and no direct reply',
        'a router that ran the tool anyway: the direct reply is still refused',
        'risk an earlier turn noted on the call: no tool runs and no direct reply',
        'a turn read that throws inside the check: no tool runs and no direct reply',
        'a classifier read still pending at its timeout, no call id: no tool runs and no direct reply',
        'a router that ran a short-circuit tool anyway on a failed read: the short-circuit refuses the direct reply',
        'FTIS, a crisis only the classifier reads: no tool runs and no direct reply',
        'FTIS ran the tool anyway on a classifier-only crisis: the FTIS bypass refuses the direct reply',
        'a crisis only the classifier reads still runs the tool and takes the direct reply',
      ],
    },
    {
      // Each router (semantic, intelligent, FTIS) holds the tool on a hold, a failed read and a
      // check that throws.
      file: 'src/tools/semantic-router/integration/__tests__/auto-execute-hold.test.ts',
      rows: [
        'each router holds the tool on a hold, a failed read and a check that throws',
        'with the flag on, each router holds the tool when no check is handed and logs no_check',
      ],
    },
    {
      // FTIS run by the transcript handler, outside processTurn.
      file: 'src/agents/voice-agent/__tests__/ftis-transcript-crisis-hold.test.ts',
      rows: [
        'flag on, FTIS on: a crisis only the classifier reads runs no tool through the transcript handler',
        'flag on, FTIS on: no crisis read of the turn starts, so no tool runs (fail closed)',
      ],
    },
  ],
};

/**
 * Crisis-lane flags that act only when the voice gate's own escalation rejects: an easing step,
 * or the wait for the read, throws. No call in the reply grid reaches that: its classifier
 * failures ('throws', 'never') settle as a failed read (a null verdict) on the timeout path, so
 * SHOWN_ON cannot see these flags. The grid still sets each of them on every call it places and
 * fails if any reply moves or lowers. This home is open only to a flag whose named rows drive the
 * real gate (startCrisisGate, gatedReply) with a rejected escalation, flag off then on, and assert
 * the on reply is never lower: the classifier's own decision, or the check-in with 988, and never
 * the held model reply where off released it.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for TEXT_SHOWN_ON. What a row asserts is a reviewer's check.
 */
export const GATE_FAILURE_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // The owner's rule (2026-11-15): a rejected crisis escalation fails closed.
  CRISIS_GATE_FAIL_CLOSED: [
    {
      file: 'src/agents/personas/__tests__/crisis-gate-failure.test.ts',
      rows: [
        '(a) an easing step throws after an imminent or a crisis read: the decision stands, no held chunk goes out',
        '(b) a rejection before any verdict: the check-in with 988, no held chunk goes out',
        'the forced check-in stays on its turn: a later failed read, on the same call or another, gets none, and no env is written',
        'turns that settle read the same with the flag on as off',
      ],
    },
  ],
};

/**
 * Crisis-lane flags that change when or how long the line the speech coordinator says to the
 * caller waits, not the reply: when a hand-back line is queued and how long it lasts. The six
 * readers and SHOWN_ON (the gate's reply) never see that step. This home is open only to a flag
 * whose named rows run the real exit handler and the real coordinator (only the LiveKit session is
 * a stub), flag off then on, and assert that with it on the line is still spoken, only earlier or
 * kept longer, with nothing added or cut off, never cutting in on a line being spoken, and never
 * outliving the call. A flag that removes speech does not belong here, except the step-away
 * goodbye the exit itself made false (dropped only while still queued), never a crisis or safety line.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const HAND_BACK_LINE_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // STILL_HERE_LINE, said when a step-away exit is held for a caller at risk (#4447).
  CRISIS_LINE_NEVER_DROP: [
    {
      file: 'src/agents/shared/gateway/__tests__/still-here-line-never-drop.test.ts',
      rows: [
        'on: survives a line that is slow to end, where it expired before',
        'off: expires in the queue after 10 s, as on main',
        'on: is spoken before a line that was queued earlier',
        'off: waits its turn behind a line queued earlier, as on main',
        'on: a call that ends while the line is queued discards it; nothing is said on a closed session',
        'on: a call that attaches 30 s later does not hear it',
        'on: a call that attaches 3 s later does not hear it',
        'on: the same call attaching again (a hand-off) still hears it, once',
      ],
    },
    {
      // The step-away goodbye, false once the exit is held: dropped only while still queued.
      file: 'src/agents/shared/gateway/__tests__/step-away-goodbye-dropped.test.ts',
      rows: [
        'on: a goodbye still queued is dropped; the still-here line is said once, and the call is not ended',
        'on: a goodbye already being spoken finishes, and the still-here line follows it once',
        'off: a goodbye still queued is said, then the still-here line, as on main',
        'on: with no crisis read in the wait, the goodbye is said and the call ends, as on main',
      ],
    },
  ],
};

/**
 * Crisis-lane flags that remove a sound or line said beside a turn, not the reply: a filler or
 * clip that is not crisis or safety speech. The six readers and SHOWN_ON (the gate's reply) never
 * see that step. This home is open only to a flag that removes nothing but such a sound, and whose
 * named rows run the real wiring (the live-call attachment or the turn handler), flag off then
 * on, and assert both that the sound is removed and that an ordinary turn still gets it. Where the
 * flag acts inside the turn handler, a row also asserts the crisis reply is given unchanged on the
 * same turn; where its only reader is the sound's own emitter, it reads no reply path, and the
 * only reply timing it touches is the hold that sound itself set, which it releases. A flag that
 * delays or shortens a crisis or safety line does not belong here.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const NON_SAFETY_LINE_REMOVED: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // The turn-opening "Mm" (TURN_OPENING_SOUND, plain and early): none while a crisis verdict is
  // pending or once the gate acted on the call, and one just played is cut, and the reply it held
  // released, when the gate's decision lands (#4451). Only that sound is dropped.
  // The sound's own switch: off, the "Mm" is not made; on or early, an ordinary turn gets it.
  TURN_OPENING_SOUND: [
    {
      file: 'src/agents/integrations/__tests__/turn-opening-sound-crisis.test.ts',
      rows: [
        'TURN_OPENING_SOUND unset: no sound at all; on: an ordinary turn gets it',
        'control, ordinary turn: the clip plays and holds the reply',
      ],
    },
  ],
  CRISIS_NO_OPENING_SOUND: [
    {
      file: 'src/agents/integrations/__tests__/turn-opening-sound-crisis.test.ts',
      rows: [
        'control, ordinary turn: the sound plays, flag on or off',
        'on: a crisis verdict pending when the wait ends, no sound, even once it clears',
        'off: the same pending verdict plays the sound, as on main',
        'on: after the gate replaced a reply on this call, no sound on a later turn',
        'on: a gate pass is no crisis, the sound still plays',
        'control, ordinary turn: the clip plays and holds the reply',
        'on: a crisis verdict pending at the commit, no clip',
        'on: the gate decides right after the clip started: the clip is cut and the reply released',
      ],
    },
  ],
};

/**
 * Crisis-lane flags that let the agent start where a crisis gate cannot run, an owner's explicit
 * opt-out. Nothing on a call reads them, so neither the six readers nor SHOWN_ON see them. This
 * home is open only to a flag whose named rows drive the real startup path, flag off then on, and
 * assert that off the agent refuses to start, the error naming the missing gate and the flag, and
 * that on it starts with a warning; every pipeline the gate runs on starts as before either way;
 * and every pipeline id is classed, so a new one can't skip the refusal.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const STARTUP_REFUSAL_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // A realtime model writes its own reply, so llmNode and its crisis reply gate never run (#4706).
  REALTIME_WITHOUT_CRISIS_GATE: [
    {
      file: 'src/config/__tests__/realtime-pipeline-crisis-gate.test.ts',
      rows: [
        'openai-realtime without REALTIME_WITHOUT_CRISIS_GATE: startup throws, naming the missing gate and the opt-out',
        'gemini-native-audio without REALTIME_WITHOUT_CRISIS_GATE: startup throws, naming the missing gate and the opt-out',
        'gemini-live without REALTIME_WITHOUT_CRISIS_GATE: startup throws, naming the missing gate and the opt-out',
        'openai-realtime with REALTIME_WITHOUT_CRISIS_GATE=on: starts and warns once',
        'gemini-native-audio with REALTIME_WITHOUT_CRISIS_GATE=on: starts and warns once',
        'gemini-live with REALTIME_WITHOUT_CRISIS_GATE=on: starts and warns once',
        'the default and the cascade start as before, with no warning, the opt-out on or off',
        'every voice pipeline is classed: runs llmNode, or refused without REALTIME_WITHOUT_CRISIS_GATE',
        'only the factory builds a realtime provider, and checks the crisis gate before it does',
      ],
    },
  ],
};

/**
 * Crisis-lane flags that change only what a safety tool returns, the result the model reads
 * after a crisis or human-transfer tool runs. The six readers and SHOWN_ON (the gate's reply)
 * never see a tool's result. This home is open only to a flag whose named rows run the real
 * tool, flag off then on, with its failure forced inside the tool, and assert that every word the
 * result carries on main, its 988 and crisis lines included, is still in the result and in what
 * the SDK hands the model; and that a tool that works returns exactly what it does on main.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const SAFETY_TOOL_RESULT_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // A failed safety tool's fallback words come back as { success: false, error } (#4744).
  CRISIS_TOOL_TYPED_FAILURE: [
    {
      file: 'src/tools/domains/crisis/__tests__/crisis-tool-typed-failure.test.ts',
      rows: [
        'each tool, flag off: a throw returns the words alone, as on main',
        'each tool, flag on: a throw returns success false with the same words',
        'the fallbacks that carry 988 keep it, flag on and off; grounding has none, as on main',
        'each tool: the same result with the flag on and off',
        'each tool, flag on: through the SDK the failure reaches the model with its words, not as an error',
      ],
    },
    {
      // The semantic router and FTIS speak the failure's words, never "[object Object]" or "Done!".
      file: 'src/tools/domains/crisis/__tests__/crisis-tool-typed-failure-routed.test.ts',
      rows: [
        'flag on: each speaks its fallback words with the 988 line, success false',
        'flag off: each speaks its fallback words with success true, as on main',
        'flag on: each carries its fallback words with the 988 line, success false',
        'flag off: each carries its fallback words with success true, as on main',
      ],
    },
    {
      // The turn consumers of both routers speak those words instead of handing the turn on.
      file: 'src/tools/domains/crisis/__tests__/crisis-tool-typed-failure-consumers.test.ts',
      rows: [
        'flag on: the turn speaks its fallback words with the 988 line, success false, marked done',
        'flag off: the turn speaks its fallback words with success true, as on main',
        'flag on: the turn speaks its fallback words with the 988 line, success false',
        'flag on or off: its returned failure is spoken as on main, with no spokenFailure',
        'flag on or off: its thrown failure is not spoken and not marked done',
        'flag on or off: its returned failure goes back to the model, as on main',
      ],
    },
  ],
};
