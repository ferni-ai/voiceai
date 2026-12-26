/**
 * One line in the turn reminder (withTurnReminder, no extra call) about a
 * snore, whistle, hum or laugh Ferni did that isn't in his words
 * (services/session/quirk-log.ts). A friend who mock-snored owns it when
 * called on it ("ha, guilty, you went quiet and I got cozy") and doesn't
 * narrate it. So: the most notable one, done since his last reply or brought
 * up by the caller within a few minutes; never breaths, sighs or "mm-hm"s.
 * Reading the caller's words here also marks a quirk as landed.
 * QUIRK_AWARENESS=on. A VOICED_QUIRKS snore is the one he owns unasked: the
 * caller's next turn gets one line to own it lightly, once, and never when
 * they sound upset (their voice, venting, hard news, crisis risk). With
 * VOICED_QUIRKS the log holds every sound he makes, so asked about one that
 * isn't in it he is told it wasn't him (a whistle is not a snore), and asked
 * about one that is, he owns it plainly with no made-up cause.
 *
 * @module agents/personas/quirk-note
 */

import type { llm } from '@livekit/agents';
import {
  isNotable,
  NOTABLE_QUIRKS,
  quirkAwarenessEnabled,
  quirkEvents,
  recordQuirkOutcome,
  type QuirkEvent,
  type QuirkKind,
  type QuirkOutcome,
} from '../../services/session/quirk-log.js';
import { flagModeOf, flagOn } from '../../config/env-flag.js';
import {
  ambientRoomWinksEnabled,
  peekEnvironmentTracker,
  type AmbientRoomHint,
} from '../../speech/ambient-reactivity/index.js';
import {
  InsideJokeLedger,
  type InsideJokeEntry,
  type InsideJokeHint,
  type InsideJokeOntologyPort,
  type QuirkGateSnapshot,
} from '../../intelligence/quirks/index.js';
import { callIsGrave } from '../integrations/presence-heavy.js';
import { isHeavyMood } from '../integrations/presence-watcher.js';
import {
  applySpokenPlayfulnessOverride,
  DEFAULT_PLAYFULNESS_LEVEL,
  detectSpokenPlayfulnessOverride,
  quirksAllowed,
  type PlayfulGateSnapshot,
  type PlayfulnessLevel,
  type QuirkGateOptions,
} from '../integrations/quirk-gate.js';
import { toolHumEnabled } from '../integrations/tool-hum.js';
import { DoorbellHoldController } from '../shared/turn-patience.js';
import { callerLaughed, callerVenting } from './turn-extras.js';

/** How long after a quirk the caller can still bring it up and get the note. */
export const ASK_WINDOW_MS = 3 * 60_000;

/** The caller talking about it. Whole words only ("human" is not a hum). */
const MENTIONS: Record<string, RegExp> = {
  snore: /\b(?:snor\w*|asleep|fell asleep|falling asleep|dozed?|dozing|nap(?:ping)?|zzz+)\b/i,
  whistle: /\b(?:whistl\w*|that tune|that song)\b/i,
  hum: /\b(?:hum|humm\w*|hummed|that tune|that song)\b/i,
  yawn: /\b(?:yawn\w*)\b/i,
  sneeze: /\b(?:sneez\w*|bless you|gesundheit|achoo)\b/i,
  hiccup: /\b(?:hiccup\w*|hiccough\w*)\b/i,
  laugh: /\b(?:laugh\w*|chuckl\w*|giggl\w*)\b/i,
};

function what(e: QuirkEvent): string {
  switch (e.kind) {
    case 'snore':
      return 'You let out a playful mock snore during the long quiet';
    case 'whistle':
      return 'You whistled a few bars to yourself in the quiet';
    case 'hum':
      return 'You hummed a little tune to yourself in the quiet';
    case 'yawn':
      return 'You let out a big yawn in the quiet';
    case 'sneeze':
      return 'You sneezed in the quiet';
    case 'hiccup':
      return 'You hiccuped in the quiet';
    default:
      return e.source === 'director'
        ? `You laughed out loud at the ${e.where === 'after' ? 'end' : 'start'} of a reply just now`
        : 'You laughed along with them a moment ago';
  }
}

type Env = Record<string, string | undefined>;

/** When Ferni's last reply started: chat items carry their creation time. */
function lastReplyAt(chatCtx: llm.ChatContext): number {
  for (let i = chatCtx.items.length - 1; i >= 0; i--) {
    const item = chatCtx.items[i];
    if (item.type === 'message' && item.role === 'assistant') return item.createdAt;
  }
  return 0;
}

interface Candidate {
  e: QuirkEvent;
  asked: boolean;
}

/**
 * Notable quirks this reply could mention: done since his last reply (`since`),
 * or brought up by the caller within ASK_WINDOW_MS. Marks the ones that landed.
 */
function candidatesFor(
  sessionId: string | undefined,
  events: QuirkEvent[],
  since: number,
  words: string,
  now: number,
  env: Env
): Candidate[] {
  const laughed = callerLaughed(words);
  const out: Candidate[] = [];
  for (const e of events) {
    if (!isNotable(e.kind) || now - e.at > ASK_WINDOW_MS) continue;
    // A snore waiting on its punchline outlives his check-in reply until the caller speaks
    const fresh = e.at > since || !!e.ownIt;
    const asked = MENTIONS[e.kind].test(words);
    if (asked) {
      e.landed = 'mentioned';
      const outcome: QuirkOutcome = 'mentioned';
      recordQuirkOutcome(sessionId, e.kind, outcome, env);
    } else if (fresh && laughed && e.kind !== 'laugh' && !e.landed) {
      e.landed = 'laughed';
      const outcome: QuirkOutcome = 'laughed';
      recordQuirkOutcome(sessionId, e.kind, outcome, env);
    }
    if (fresh || asked) out.push({ e, asked });
  }
  return out;
}

/** What they're asking about first, then the most notable, then the latest. */
const rank = (c: Candidate): number =>
  (c.asked ? 0 : 10) + NOTABLE_QUIRKS.indexOf(c.e.kind as QuirkKind);

/** VOICED_QUIRKS: "did you just snore?", "were you whistling?", "what's that tune?". */
const ASKS_IF_HIM =
  /\b(?:did|were|was|are|is)\s+(?:that\s+)?(?:you|ya)\b|\bthat\s+(?:was\s+)?you\b|\bwhat(?:'s|\s+is|\s+was)\s+that\b/i;
/** The sound they ask about: the kinds that would answer it, and what to call it. */
const ASKED_SOUNDS: ReadonlyArray<[QuirkKind[], string, RegExp]> = [
  [['snore'], 'snore', /\bsnor\w*/i],
  [['whistle'], 'whistle', /\bwhistl\w*/i],
  [['hum'], 'hum', /\b(?:hum|humm\w*)\b/i],
  [['whistle', 'hum'], 'tune', /\b(?:tune|song|melody)\b/i],
  [['yawn'], 'yawn', /\byawn\w*/i],
  [['sneeze'], 'sneeze', /\bsneez\w*/i],
  [['hiccup'], 'hiccup', /\bhiccup\w*/i],
];
/** BLOOPER_SOUNDS' slips: no made-up cause for them, ever (Ferni has no body to blame). */
const BLOOPER_KINDS: readonly QuirkKind[] = ['sneeze', 'hiccup'];
const A_SOUND: Partial<Record<QuirkKind, string>> = {
  snore: 'a snore',
  whistle: 'a whistle',
  hum: 'a hum',
  yawn: 'a yawn',
  sneeze: 'a sneeze',
  hiccup: 'a hiccup',
};

/**
 * VOICED_QUIRKS (every sound he makes is logged): they ask if a sound was him
 * and no sound like it is in the playback record within ASK_WINDOW_MS, so it
 * wasn't him. '' when one is, on a crisis turn, or when the record can't vouch
 * for it (TOOL_HUM's hum isn't logged).
 */
function notHimNote(
  events: QuirkEvent[],
  candidates: Candidate[],
  words: string,
  turn: QuirkTurn & { now: number },
  env: Env
): string {
  if (!flagOn('VOICED_QUIRKS', env) || turn.careful || candidates.some((c) => c.asked)) return '';
  if (!ASKS_IF_HIM.test(words)) return '';
  const { now } = turn;
  const hit = ASKED_SOUNDS.find(([, , re]) => re.test(words));
  if (!hit || (hit[0].includes('hum') && toolHumEnabled(env))) return '';
  // BLOOPER_SOUNDS off: no sneeze or hiccup can play, so their asks get no note (as before).
  if (
    BLOOPER_KINDS.some((k) => hit[0].includes(k)) &&
    flagModeOf('BLOOPER_SOUNDS', env) === 'off'
  ) {
    return '';
  }
  const [kinds, noun] = hit;
  const recent = events.filter((e) => A_SOUND[e.kind] !== undefined && now - e.at <= ASK_WINDOW_MS);
  if (recent.some((e) => kinds.includes(e.kind))) return '';
  const last = recent.at(-1);
  const played = last
    ? `What played from you was ${A_SOUND[last.kind]}, not a ${noun}.`
    : 'Nothing like that played from you in the last few minutes.';
  return `[If they're asking whether that ${noun} was you: it wasn't. ${played} Say so lightly; don't claim it or make up a cause.]`;
}

const OWN_IT =
  'They just spoke after it: own it lightly in a few words before you answer (something like oh, was I snoring? sorry, long day), just this once, then carry on.';
/** BLOOPER_SOUNDS: a sneeze or hiccup gets the plain thing a person says. */
const EXCUSE_ME =
  'They just spoke after it: start with a quick, light "oh, excuse me!" (or "sorry about that"), just this once, then answer them. No story about it.';

/** What he does with it. Asked, VOICED_QUIRKS owns it plainly with no made-up cause ("must have been the coffee"). */
function tailFor(asked: boolean, punchline: boolean, env: Env, kind?: QuirkKind): string {
  if (!asked && punchline) return kind === 'snore' ? OWN_IT : EXCUSE_ME;
  if (!asked) return "If they bring it up, own it playfully; don't announce it yourself.";
  return flagOn('VOICED_QUIRKS', env) || (kind !== undefined && BLOOPER_KINDS.includes(kind))
    ? "They seem to be asking about it: own it plainly as yours. A light joke is fine; don't deny it or make up a cause (the coffee, the house, the line)."
    : "They seem to be asking about it: own it playfully, say why if they want to know, and don't deny it or explain it away.";
}

interface QuirkCallbackInput {
  readonly gate: QuirkGateSnapshot | null | undefined;
  readonly callIndex: number;
  readonly ledger?: InsideJokeLedger;
  readonly entries?: readonly InsideJokeEntry[];
  readonly ontologyPort?: InsideJokeOntologyPort;
  readonly ownerKey?: string;
  readonly lastCallbackCallIndex?: number | null;
  readonly topicTags?: readonly string[];
  readonly minorHeld?: boolean;
}

/** This turn: how the caller sounds (`careful` is a crisis turn, turn-request.ts), and when. */
export interface QuirkTurn {
  mood?: string;
  careful?: boolean;
  now?: number;
  /** Structural fail-closed gate snapshot for ambient room winks. */
  gate?: PlayfulGateSnapshot | null;
  /** Optional monotonic turn index for single-turn ambient hint expiry. */
  turnIndex?: number;
  /** Optional session doorbell hold controller synchronized on doorbell/speech/gate turns. */
  doorbellHold?: DoorbellHoldController;
  /**
   * INSIDE_JOKE_CALLBACKS: the ledger and gate for an inside-joke hint. Not wired yet: no
   * production caller passes it (turn-request.ts passes mood and careful only), so the flag
   * changes nothing in a call until a follow-up PR wires it.
   */
  callback?: QuirkCallbackInput;
}

function upset(sessionId: string | undefined, words: string, turn: QuirkTurn): boolean {
  return (
    !!turn.careful ||
    isHeavyMood(turn.mood) ||
    callerVenting(words) ||
    callIsGrave(sessionId, [words])
  );
}

function joinNotes(primary: string, ambient: string): string {
  if (!primary) return ambient;
  return ambient ? `${primary}\n${ambient}` : primary;
}

function ambientRoomNote(
  sessionId: string | undefined,
  words: string,
  turn: QuirkTurn,
  now: number,
  env: Env
): string {
  if (!ambientRoomWinksEnabled(env)) return '';
  const spokenOverride: PlayfulnessLevel | null = detectSpokenPlayfulnessOverride(words);
  const effectiveGate: PlayfulGateSnapshot | null | undefined = turn.gate
    ? applySpokenPlayfulnessOverride(
        {
          ...turn.gate,
          sessionPlayfulness:
            spokenOverride ?? turn.gate.sessionPlayfulness ?? DEFAULT_PLAYFULNESS_LEVEL,
        },
        words
      )
    : turn.gate;
  const callerSpoke = words.trim() !== '';
  const tracker = sessionId ? peekEnvironmentTracker(sessionId) : undefined;
  const gateOptions: QuirkGateOptions = { minPlayfulness: 'subtle' };
  if (!quirksAllowed(effectiveGate, gateOptions) || upset(sessionId, words, turn)) {
    tracker?.clearRoomHint();
    DoorbellHoldController.syncFromTurn(turn.doorbellHold, {
      hint: null,
      callerSpoke,
      gate: effectiveGate,
      now,
      env,
    });
    return '';
  }
  const hint: AmbientRoomHint | null = tracker
    ? tracker.consumeRoomHint({ now, turn: turn.turnIndex, gate: effectiveGate, env })
    : null;
  DoorbellHoldController.syncFromTurn(turn.doorbellHold, {
    hint,
    callerSpoke,
    gate: effectiveGate,
    now,
    env,
  });
  return hint ? `[${hint.promptLine}]` : '';
}

function awarenessTurnNote(
  sessionId: string | undefined,
  chatCtx: llm.ChatContext,
  words: string,
  turn: QuirkTurn,
  env: Env
): string {
  const now = turn.now ?? Date.now();
  const ambient = ambientRoomNote(sessionId, words, turn, now, env);
  if (!quirkAwarenessEnabled(env)) return ambient;
  const events = quirkEvents(sessionId);
  const candidates = candidatesFor(sessionId, events, lastReplyAt(chatCtx), words, now, env);
  // The snore's punchline is for the caller's next turn only, used or not. A reply Ferni
  // starts himself (a check-in, no caller words) leaves it for when they speak.
  const spoke = words.trim() !== '';
  const ownIt = spoke && events.some((x) => x.ownIt);
  if (spoke) for (const x of events) x.ownIt = false;
  const denied = notHimNote(events, candidates, words, { ...turn, now }, env);
  if (denied || candidates.length === 0) return joinNotes(denied, ambient);
  const { e, asked } = candidates.sort((a, b) => rank(a) - rank(b) || b.e.at - a.e.at)[0];
  const why = e.reason ? ` (${e.reason})` : '';
  const owned = e.kind === 'snore' || e.kind === 'sneeze' || e.kind === 'hiccup';
  const punchline = ownIt && owned && !asked && !upset(sessionId, words, turn);
  const tail = tailFor(asked, punchline, env, e.kind);
  return joinNotes(`[${what(e)}${why}. ${tail}]`, ambient);
}

function callbackHintFor(
  sessionId: string | undefined,
  words: string,
  turn: QuirkTurn
): InsideJokeHint | null {
  const input = turn.callback;
  if (!input || upset(sessionId, words, turn)) return null;
  if (detectSpokenPlayfulnessOverride(words) === 'quiet') return null;
  const snapshot = input.gate;
  if (!snapshot || input.minorHeld === true || snapshot.minorHeld === true) return null;
  const playfulness: PlayfulnessLevel = snapshot.sessionPlayfulness ?? DEFAULT_PLAYFULNESS_LEVEL;
  const effectiveGate: QuirkGateSnapshot = applySpokenPlayfulnessOverride(
    { ...snapshot, sessionPlayfulness: playfulness },
    words
  );
  if (!quirksAllowed(effectiveGate, { requireSoloOwner: true })) return null;
  const ledger =
    input.ledger ??
    new InsideJokeLedger({
      entries: input.entries,
      lastCallbackCallIndex: input.lastCallbackCallIndex,
      port: input.ontologyPort,
      ownerKey: input.ownerKey,
      gatePredicate: (gate) => quirksAllowed(gate, { requireSoloOwner: true }),
    });
  return ledger.selectHint({
    gate: effectiveGate,
    minorHeld: input.minorHeld,
    nowMs: turn.now ?? Date.now(),
    callIndex: input.callIndex,
    lastCallbackCallIndex: input.lastCallbackCallIndex,
    topicTags: input.topicTags,
    utterance: words,
  });
}

/**
 * The note for this reply, or '' (flag off, nothing notable since his last
 * reply, nothing the caller is asking about). `words` are the caller's words
 * this reply answers.
 */
export function quirkTurnNote(
  sessionId: string | undefined,
  chatCtx: llm.ChatContext,
  words: string,
  turn: QuirkTurn = {},
  env: Env = process.env
): string {
  const baseNote = awarenessTurnNote(sessionId, chatCtx, words, turn, env);
  if (!flagOn('INSIDE_JOKE_CALLBACKS', env)) return baseNote;
  const hint = callbackHintFor(sessionId, words, turn);
  if (!hint) return baseNote;
  return baseNote ? `${baseNote}\n${hint.promptNote}` : hint.promptNote;
}
