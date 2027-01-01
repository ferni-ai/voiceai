/**
 * The turn style half of the per-turn reminder (turn-request.ts): this reply's
 * shape from the caller's words and the signals that steer it (support holds,
 * own story, quiet caller, learned length), plus the per-call seed its draws use.
 */

import type { llm } from '@livekit/agents';

import { createLogger } from '../../utils/safe-logger.js';
import { TURN_CONTEXT_HEADER } from '../multi-agent/turn-intelligence.js';
import { latestUserText } from '../../tools/retrieval/turn-tool-retrieval.js';
import { asAnswer } from './answer-turn.js';
import { greetsBack } from './greeted-back.js';
import { helloBackFor } from './hello-back.js';
import { listeningReply } from './listen-first-turn.js';
import { callerTurnsOf } from './happy-exits.js';
import { withPlayful } from './ferni-playful-turn.js';
import { withCallTrouble, withCrisisRisk, withSupportHold } from './turn-holds.js';
import { isQuietCaller, presentAck, quietCallerEnabled } from './quiet-caller.js';
import { modelSignals, PLAIN_SIGNALS, regexSignals, type TurnSignals } from './turn-extras.js';
import { lengthAdaptive, lengthLearned, recentTurns, textureLearned } from './turn-length.js';
import { substanceOf } from './turn-substance.js';
import { unlockViewFor } from '../../tools/handoff/locked-teammates.js';
import { callerMove, rngFor, turnShapeEnabled, turnShapeFor } from './turn-shape.js';
import type { TurnShape } from './turn-shape.js';
import {
  understandingFor,
  understandingMode,
  understandingStatusFor,
} from './turn-understanding.js';
import { TURN_STYLE_REMINDER } from './turn-style.js';
import { burstLine } from './vocal-bursts.js';
import { withHeavyMoment } from './heavy-turn.js';
import { withLaughCap } from './laugh-ledger.js';
import { flagOn } from '../../config/env-flag.js';
import { buildMiCoachingCue } from '../../services/coaching/index.js';
import { SCRIPT_FREE_BASE, scriptFreeShapeFor } from './script-free.js';
import { frontierTurnHint } from './frontier-turn-directive.js';
import { repeatNoteFor } from './repeat-aware.js';

const log = createLogger({ module: 'FerniAgent' });

/**
 * This reply's shape (turn-shape.ts) from the caller's latest words, or the
 * single style reminder when shaping is off, there are no words, or the
 * caller asked for none (a crisis reply must not be held to a few words).
 */
export function styleFor(
  chatCtx: llm.ChatContext,
  session: object,
  shape: boolean,
  state: { ownStory?: boolean; brief?: boolean; stays?: string } = {},
  {
    answering = false,
    plain = false,
    exitsHeld = false,
  }: { answering?: boolean; plain?: boolean; exitsHeld?: boolean } = {}
): { text: string; turn?: TurnShape } {
  const said = shape && turnShapeEnabled() ? latestUserText(chatCtx) : null;
  if (!said) return { text: plain ? SCRIPT_FREE_BASE : TURN_STYLE_REMINDER };
  const listening = listeningReply(said, chatCtx, session, plain, exitsHeld);
  if (listening) return { text: listening };
  // Seeded per call and words: preemptive and final requests agree; another call may differ.
  const { signals, source } = signalsFor(session, said);
  const held = withSupportHold(session, said, signals, source);
  const sig = answering ? asAnswer(held ?? regexSignals(said, callerMove(said))) : held;
  // HELLO_BACK_HOLD=on: only a hello after his question, which stays open (hello-back.ts).
  const hello = helloBackFor(chatCtx.items, said, sig);
  const greeted = withGreetedBack(hello.signals, said, chatCtx);
  const told = withRecent(withOwnStory(greeted, said, state), said, chatCtx);
  const quiet = withQuiet(told, said, chatCtx);
  const marked = withHeavyMoment(withPlayful(session, said, quiet), chatCtx);
  const shaped = withLaughCap(session, said, marked); // LAUGH_CAP: no laugh line it would strip
  const troubled = withCrisisRisk(session, said, withCallTrouble(session, said, shaped, source));
  const sized = withSubstance(troubled, said, chatCtx, session);
  // exits-held.ts: no "No question this time" line on a held turn.
  const asked = exitsHeld
    ? { ...(sized ?? regexSignals(said, callerMove(said))), exitsHeld }
    : sized;
  const { turn, burst } = shapeFor(session, said, asked, shaped, plain);
  const miCue =
    !plain && !exitsHeld && flagOn('MI_CHANGE_TALK_COACHING')
      ? buildMiCoachingCue({ utterance: said, crisisActive: Boolean(troubled?.crisisRisk) })
      : null;
  const shapedText = [turn.reminder, burst, miCue?.hint].filter(Boolean).join(' ');
  const shapedExtras = [
    ...turn.extras,
    ...(burst ? ['vocal_burst'] : []),
    ...(miCue ? ['mi_coaching'] : []),
  ];
  const { text, extras } = hello.finish(
    {
      text: shapedText,
      extras: shapedExtras,
    },
    troubled
  );
  const frontierCareful = Boolean(
    troubled?.crisisRisk ||
    troubled?.supportFirst ||
    troubled?.heavy ||
    troubled?.careful ||
    troubled?.trouble
  );
  const frontierHint = frontierTurnHint(session, said, { careful: frontierCareful });
  // REPEAT_AWARE=on: a phrase he's said in two replies already gets other words (repeat-aware.ts).
  const repeat = repeatNoteFor(chatCtx.items, { careful: frontierCareful });
  const finalText = [text, frontierHint, repeat].filter(Boolean).join(' ');
  // At the moment the reply is asked for: what live mode would have had (shadow too).
  const understood = understandingStatusFor(session, said);
  log.info(
    { move: turn.move, shape: turn.shape, extras, source, understood, answering },
    'TURN_SHAPE'
  );
  return { text: finalText, turn };
}

/**
 * The turn shape (turn-shape.ts), then VOCAL_BURSTS=on's own draw, so the shape is
 * the same either way. SCRIPT_FREE_REMINDER=on: no style in it and no burst (script-free.ts).
 */
function shapeFor(
  session: object,
  said: string,
  signals: TurnSignals | undefined,
  shaped: TurnSignals | undefined,
  plain: boolean
): { turn: TurnShape; burst: string } {
  const rng = rngFor(`${callSeed(session)}:${said}`);
  if (plain) return { turn: scriptFreeShapeFor(said, rng, signals), burst: '' };
  const turn = turnShapeFor(said, rng, undefined, signals);
  const seed = rngFor(`${callSeed(session)}:${said}:burst`);
  const sig = shaped ?? regexSignals(said, callerMove(said));
  // VOCAL_BURSTS_PER_PERSONA: the speaker's own sounds, no wince before an unwelcome answer.
  const burstTurn = { personaId: speakerOf(session), extras: turn.extras };
  return { turn, burst: burstLine(session, sig, seed, process.env, burstTurn) };
}

/** Who is answering: the persona the session's userData names (a swap sets it), Ferni by default. */
function speakerOf(session: object): string {
  return unlockViewFor((session as { userData?: unknown }).userData).currentAgentId ?? 'ferni';
}

/**
 * TURN_LENGTH / TURN_TEXTURE=learned: the turns before this reply, which set its length
 * (turn-length.ts). Spoken words only: per-turn notes ride after a blank line or as a header.
 */
function withRecent(
  signals: TurnSignals | undefined,
  said: string,
  chatCtx: llm.ChatContext
): TurnSignals | undefined {
  if (!lengthLearned() && !textureLearned()) return signals;
  const turns = chatCtx.items.flatMap((item) => {
    if (item.type !== 'message' || (item.role !== 'user' && item.role !== 'assistant')) return [];
    const text = (item.textContent ?? '').split('\n')[0].trim();
    return text && !text.startsWith(TURN_CONTEXT_HEADER)
      ? [{ ferni: item.role === 'assistant', text }]
      : [];
  });
  return { ...(signals ?? regexSignals(said, callerMove(said))), recent: recentTurns(turns) };
}

/**
 * TURN_LENGTH=adaptive: whether this turn needs a real answer (turn-substance.ts). Never on a call
 * with crisis risk, whose length stays learned; a crisis turn itself is never shaped (styleFor).
 */
function withSubstance(
  signals: TurnSignals | undefined,
  said: string,
  chatCtx: llm.ChatContext,
  session: object
): TurnSignals | undefined {
  if (!lengthAdaptive()) return signals;
  const sig = signals ?? regexSignals(said, callerMove(said));
  if (sig.crisisRisk) return signals;
  // Who is answering: a specialist asked about their own beat needs substance.
  const substance = substanceOf(said, sig.move, {
    items: chatCtx.items,
    speaker: speakerOf(session),
  });
  return substance ? { ...sig, substance } : signals;
}

/**
 * TURN_UNDERSTANDING=live: the model's reading of the caller decides (plain
 * when it has nothing for these words yet); otherwise the regexes, as before.
 */
export function signalsFor(
  session: object,
  said: string
): { signals: TurnSignals | undefined; source: 'model' | 'plain' | 'regex' } {
  if (understandingMode() !== 'live') return { signals: undefined, source: 'regex' };
  const understood = understandingFor(session, said);
  return understood
    ? { signals: modelSignals(understood), source: 'model' }
    : { signals: PLAIN_SIGNALS, source: 'plain' };
}

/** GREETED_BACK_NOTE: only a hello back to his question, so not his own to answer (#4535). */
function withGreetedBack(
  signals: TurnSignals | undefined,
  said: string,
  chatCtx: llm.ChatContext
): TurnSignals | undefined {
  if (!greetsBack(chatCtx.items, said)) return signals;
  return { ...(signals ?? regexSignals(said, callerMove(said))), greetedBack: true };
}

/** FERNI_STATE=on: his state's say on a story of his own rides with the signals (ferni-state.ts). */
function withOwnStory(
  signals: TurnSignals | undefined,
  said: string,
  { ownStory, brief, stays }: { ownStory?: boolean; brief?: boolean; stays?: string }
): TurnSignals | undefined {
  if (ownStory === undefined) return signals;
  // SELF_SHARE_WHEN_ASKED=on: asked about him, a short answer and no story (self-share-asked.ts).
  const selfBrief = brief === true ? { selfBrief: true } : {};
  // SELF_SHARE_STAYS=on: asked about him, no turn-back question (a follow-up's note is the model's call).
  const selfStays = stays === 'asked' || stays === 'no_detail' ? { selfStays: true } : {};
  const base = signals ?? regexSignals(said, callerMove(said));
  return { ...base, ownStory, ...selfBrief, ...selfStays };
}

/**
 * QUIET_CALLER=on: a caller saying very little gets room, not advice
 * (quiet-caller.ts); "I'm still here" reads as an ack.
 */
function withQuiet(
  signals: TurnSignals | undefined,
  said: string,
  chatCtx: llm.ChatContext
): TurnSignals | undefined {
  if (!quietCallerEnabled()) return signals;
  const sig = signals ?? regexSignals(said, callerMove(said));
  const quiet = isQuietCaller(callerTurnsOf(chatCtx));
  const move = presentAck(said) ? 'ack' : sig.move;
  return quiet || move !== sig.move ? { ...sig, move, quiet } : sig;
}

const callSeeds = new WeakMap<object, string>();
export function callSeed(session: object): string {
  let seed = callSeeds.get(session);
  if (!seed) {
    seed = Math.random().toString(36).slice(2);
    callSeeds.set(session, seed);
  }
  return seed;
}
