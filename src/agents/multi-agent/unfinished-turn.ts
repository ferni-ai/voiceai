/**
 * Don't answer half a sentence.
 *
 * Dev call, 2026-10-03: ink-2 ended the caller's turn mid-sentence and Ferni
 * answered the fragment. "We don't get" | "caught up in reviews.", "All
 * right, now to, it's not" | "yet. Hello, how does that make you feel?",
 * "When you go to sleep, what do you dream" | "of?". The caller went on
 * 0.5-0.7 s later (2.0 s after "I don't say she goes").
 *
 * Ink-2 reports no end-of-turn probability, but it punctuates a sentence it
 * hears as finished: in that call and the one before, all 20 complete finals
 * ended in . ? or !, and all 7 fragments ended in neither. So a turn without
 * end punctuation sounds unfinished, and one that also ends on a conjunction,
 * preposition, article, filler, auxiliary or comma even more so.
 *
 * Such a turn is held open (patches/@livekit__agents@1.11.1.patch,
 * UNFINISHED_TURN_HELD): it isn't committed, so when the caller goes on,
 * ink's next final joins it and Ferni answers the whole sentence once. When
 * they don't, it is answered after the hold. Turns that sound finished are
 * not delayed. UNFINISHED_TURN_HOLD=off answers every turn at once again.
 *
 * @module agents/multi-agent/unfinished-turn
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { noteTurnTiming } from '../../speech/output-control/turn-timing.js';
import { agentAudible } from '../../utils/playing-through.js';
import { isBackchannel, words } from './barge-in-fastpath.js';
import { TURN_KEEPER_GRACE_MS } from './turn-keeper.js';

/** Hold for a turn ending on a word that needs more after it. */
export const DANGLING_HOLD_MS = 2000;
/** Hold for a turn that ink didn't punctuate as finished. */
export const UNPUNCTUATED_HOLD_MS = 1500;
/**
 * The turn keeper answers a hanging final after TURN_KEEPER_GRACE_MS of quiet;
 * the hold must end first or the keeper answers the fragment on its own.
 */
const MAX_HOLD_MS = TURN_KEEPER_GRACE_MS - 500;

/** Words a finished sentence doesn't end on. */
// prettier-ignore
const DANGLING_WORDS = new Set([
  // conjunctions and relative words
  'and', 'but', 'or', 'nor', 'so', 'because', 'cause', 'cuz', 'if', 'when', 'while',
  'although', 'though', 'unless', 'until', 'than', 'that', 'which', 'who', 'whose',
  'where', 'whether',
  // prepositions
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'about', 'from', 'by', 'into', 'onto',
  'as', 'over', 'under', 'after', 'before', 'between', 'through', 'without', 'around',
  // articles and determiners
  'a', 'an', 'the', 'my', 'your', 'his', 'her', 'our', 'their', 'its', 'this',
  'these', 'those', 'some', 'any', 'every',
  // fillers
  'um', 'uh', 'er', 'erm', 'like',
  // auxiliaries and negation
  'is', 'are', 'was', 'were', 'am', 'be', 'been', 'have', 'has', 'had', 'do', 'does',
  'did', 'will', 'would', 'can', 'could', 'should', 'might', 'must', 'gonna', 'wanna',
  'gotta', 'not', 'just', 'really',
  // a subject with nothing after it ("I", "so I")
  'i',
]);

/**
 * Words no sentence ends on, even one ink closed with a period: "...and." / "...um." is a
 * thought that stopped (#4242). Narrower than DANGLING_WORDS, whose other words end real
 * sentences ("I think so.", "I wanted to.", "Just because.", "Turn it on.").
 */
const NEVER_LAST_WORDS = new Set(['and', 'but', 'or', 'um', 'uh', 'er', 'erm']);

/** Short replies that are whole turns even when ink leaves them unpunctuated. */
const WHOLE_SHORT_REPLIES = new Set(['no', 'nope', 'nah', 'hi', 'hello', 'hey', 'bye', 'thanks']);

/**
 * A stop command is a whole turn too (#2657). Prod AJ_JbTguxw4hwRw: with music
 * playing, "Hey, Ferni, can you stop" came unpunctuated, was held twice, and the
 * stop came 4.4 s after the caller finished. It is the turn where waiting hurts
 * most: something is playing over the caller. Only the whole turn counts: an
 * optional lead-in ("hey Ferni", "can you", "please"), the command, an optional
 * "please" or "now". "Don't stop", "I can't stop" and "stop and" are still held.
 */
// prettier-ignore
const STOP_COMMANDS = [
  'stop', 'stop it', 'stop that', 'stop the music', 'stop talking', 'stop playing',
  'pause the music', 'turn it off', 'shut it off', 'just enough', 'thats enough',
  'be quiet', 'shh', 'shush',
].map((command) => command.split(' '));

/**
 * A pause request is not a stop: "hold on", "hang on", "wait" ("no wait", "wait
 * wait wait", "can you wait", "just wait", "please wait", "will you hold on"),
 * and the bare "enough", "quiet", "pause" ("pause it"): "enough about me, how
 * are you", "quiet down, the kids are sleeping", "pause for a second while I
 * think" (Seth, 2026-10-29).
 * A caller who says "hold on" usually keeps talking ("...let me think about
 * what I want to say"), and the first final arrives alone: committing it made
 * Ferni answer "hold on" in all 14 split-final pairs the #3047 verifier tried
 * (#2657, Seth 2026-10-29). So they wait like any unpunctuated turn, unless
 * PAUSE_REQUEST_COMMITS_TURN=on, which restores #3047's immediate commit.
 */
const PAUSE_REQUESTS = [
  ['hold', 'on'],
  ['hang', 'on'],
  ['wait'],
  ['enough'],
  ['quiet'],
  ['pause'],
  ['pause', 'it'],
];

// prettier-ignore
const COMMAND_LEAD_IN = new Set([
  'hey', 'hi', 'ferni', 'ok', 'okay', 'oh', 'no', 'wait', 'please', 'can', 'could', 'would',
  'will', 'you', 'just',
]);
const COMMAND_TAIL = new Set(['please', 'now']);

/** The whole turn is one of `commands` ("can you stop", "no wait", "shh"). */
function isCommand(ws: readonly string[], commands: ReadonlyArray<readonly string[]>): boolean {
  const said = ws.map((w) => (/^sh+$/.test(w) ? 'shh' : w)); // "Shhh", "Sh"
  let end = said.length;
  while (end > 0 && COMMAND_TAIL.has(said[end - 1])) end--;
  return commands.some((command) => {
    const start = end - command.length;
    if (start < 0 || command.some((w, i) => said[start + i] !== w)) return false;
    return said.slice(0, start).every((w) => COMMAND_LEAD_IN.has(w));
  });
}

export type Unfinishedness = 'finished' | 'dangling' | 'unpunctuated';

export function unfinishedness(transcript: string, env: Env = process.env): Unfinishedness {
  // Closing quotes and brackets don't change where the sentence ends.
  const text = transcript.trim().replace(/["')\]]+$/, '');
  const ws = words(text);
  if (ws.length === 0) return 'finished';
  if (
    text.endsWith('.') &&
    NEVER_LAST_WORDS.has(ws[ws.length - 1]) &&
    flagOn('UNFINISHED_TURN_PERIOD_DANGLING', env)
  )
    return 'dangling';
  if (/[.?!]$/.test(text) && !/\.\.\.$/.test(text)) return 'finished';
  if (/(,|-|—|…|\.\.\.)$/.test(text)) return 'dangling';
  // Before the dangling words: "hold on" ends on one.
  if (isCommand(ws, STOP_COMMANDS)) return 'finished';
  if (flagOn('PAUSE_REQUEST_COMMITS_TURN', env) && isCommand(ws, PAUSE_REQUESTS)) return 'finished';
  // Before the backchannel check: "um", "uh" and "yeah, um" are backchannel
  // words too, but someone ending on them is gathering a thought.
  if (DANGLING_WORDS.has(ws[ws.length - 1])) return 'dangling';
  if (isBackchannel(ws) || ws.every((w) => WHOLE_SHORT_REPLIES.has(w))) return 'finished';
  return 'unpunctuated';
}

/** How long to wait for more before answering this turn; 0 answers at once. */
export function unfinishedTurnHoldMs(transcript: string, env: Env = process.env): number {
  const kind = unfinishedness(transcript, env);
  if (kind === 'finished') return 0;
  return Math.min(kind === 'dangling' ? DANGLING_HOLD_MS : UNPUNCTUATED_HOLD_MS, MAX_HOLD_MS);
}

/** Maximum age (ms) of a live Multimodal EOT decision before falling back to syntax heuristics. */
const EOT_HOLD_HINT_MAX_AGE_MS = 4000;

export interface MultimodalEotHoldHint {
  readonly transcript: string;
  readonly action: 'end_turn' | 'hold_turn';
  readonly recommendedWaitMs: number;
  readonly recordedAt: number;
}

const eotHoldHints = new WeakMap<object, MultimodalEotHoldHint>();

function sameWords(a: readonly string[], b: readonly string[]): boolean {
  return a.length > 0 && a.length === b.length && a.every((w, i) => w === b[i]);
}

/** Store or clear the latest live Multimodal EOT decision for a session (LIVEKIT_EOT_V1_1). */
export function setMultimodalEotHoldHint(
  session: object,
  hint: MultimodalEotHoldHint | null
): void {
  if (!hint) eotHoldHints.delete(session);
  else eotHoldHints.set(session, hint);
}

/**
 * Resolve unfinished-turn hold using a fresh live Multimodal EOT decision when available,
 * falling back to `unfinishedTurnHoldMs` when no matching fresh hint exists.
 */
function resolveUnfinishedTurnHoldMs(
  transcript: string,
  hint: MultimodalEotHoldHint | undefined,
  env: Env = process.env,
  now: number = Date.now()
): number {
  const ws = words(transcript);
  if (ws.length === 0 || isCommand(ws, STOP_COMMANDS)) return 0;
  if (
    hint &&
    now - hint.recordedAt <= EOT_HOLD_HINT_MAX_AGE_MS &&
    sameWords(words(hint.transcript), ws)
  ) {
    if (hint.action === 'end_turn') return 0;
    return Math.min(Math.max(0, Math.round(hint.recommendedWaitMs)), MAX_HOLD_MS);
  }
  return unfinishedTurnHoldMs(transcript, env);
}

/** The hook the patched AgentActivity.onEndOfTurn reads from the session. */
export interface UnfinishedTurnHoldSession {
  unfinishedTurnHoldMs?: (transcript: string) => number;
}

/**
 * Install the hold on a live session. Returns whether it was installed. `unlabel` gives a
 * turn's words without its group call labels (turn-label.ts stripTurnLabel). It is required
 * so the live wiring can't drop it unnoticed; a caller with no labels passes the text back.
 */
export function installUnfinishedTurnHold(
  session: object,
  env: Record<string, string | undefined>,
  unlabel: (transcript: string) => string
): boolean {
  if (env.UNFINISHED_TURN_HOLD === 'off') return false;
  (session as UnfinishedTurnHoldSession).unfinishedTurnHoldMs = (transcript) => {
    const clean = unlabel(transcript);
    const hint = eotHoldHints.get(session);
    return hint ? resolveUnfinishedTurnHoldMs(clean, hint, env) : unfinishedTurnHoldMs(clean);
  };
  return true;
}

/**
 * Tell the TURN_RECEIPT each hold decision (0: answered at once). The receipt times a
 * hold from the decision to the commit that follows it (turn-receipt-timing.ts), so a
 * hold the caller cut short by going on is not counted as one that ran out.
 */
export function reportUnfinishedTurnHolds(session: object, sessionId: string): void {
  const held = session as UnfinishedTurnHoldSession;
  const decide = held.unfinishedTurnHoldMs;
  if (!decide) return;
  held.unfinishedTurnHoldMs = (transcript) => {
    const ms = decide(transcript);
    noteTurnTiming(sessionId, 'unfinishedTurn', ms);
    return ms;
  };
}

/**
 * The other side of the hold: answer a turn that is clearly over sooner.
 *
 * In stt turn detection LiveKit commits a turn no sooner than its minimum
 * endpointing delay after the caller stops (turn-patience.ts: 300 ms), even
 * when ink-2 has already ended it. On 2026-10-09/10 15% (dev) and 33% (prod)
 * of turns committed at exactly that floor (eouDelayMs 300-320), i.e. ink was
 * done earlier and the floor alone held the reply back.
 *
 * ENDPOINT_FAST_FINISHED=on lowers the floor to ENDPOINT_FINISHED_MIN_MS (150)
 * while the caller's latest words read as a finished sentence of three or
 * more words (ends in . ? or !, no trailing "..."), and puts it back for
 * anything else. A short "Yeah." or "No." keeps the full wait: people often go
 * on after one. Ink still decides that the turn has ended; only the floor
 * after its decision moves. The floor is never changed while Ferni is
 * speaking (an overlapping caller's endpointing state stays untouched).
 */
export const DEFAULT_FINISHED_MIN_MS = 150;
const MIN_FINISHED_WORDS = 3;

/** The endpointing floor for a turn whose latest words are `transcript`. */
export function finishedTurnMinDelayMs(transcript: string, baseMs: number, fastMs: number): number {
  if (unfinishedness(transcript) !== 'finished') return baseMs;
  const ws = words(transcript);
  if (ws.length < MIN_FINISHED_WORDS || isBackchannel(ws)) return baseMs;
  if (!/[.?!]["')\]]*\s*$/.test(transcript.trim())) return baseMs;
  return Math.min(fastMs, baseMs);
}

interface EndpointingSession {
  on(event: string, handler: (ev: unknown) => void): unknown;
  off(event: string, handler: (ev: unknown) => void): unknown;
  agentState?: string;
  updateOptions(options: { turnHandling: { endpointing: { minDelay: number } } }): void;
}

/** Install the fast floor on a live session (`unlabel` as above). A detach, or null when off. */
export function installFinishedTurnEndpointing(
  session: EndpointingSession,
  baseMs: number,
  env: Record<string, string | undefined>,
  onChange: (minDelayMs: number) => void,
  unlabel: (transcript: string) => string
): (() => void) | null {
  if (env.ENDPOINT_FAST_FINISHED !== 'on') return null;
  const raw = Number(env.ENDPOINT_FINISHED_MIN_MS ?? DEFAULT_FINISHED_MIN_MS);
  const fastMs = Number.isFinite(raw) && raw >= 50 ? raw : DEFAULT_FINISHED_MIN_MS;
  let current = baseMs;
  const onTranscript = (ev: unknown): void => {
    const transcript = unlabel((ev as { transcript?: string } | undefined)?.transcript ?? '');
    if (!transcript.trim() || agentAudible(session)) return;
    const next = finishedTurnMinDelayMs(transcript, baseMs, fastMs);
    if (next === current) return;
    current = next;
    session.updateOptions({ turnHandling: { endpointing: { minDelay: next } } });
    onChange(next);
  };
  session.on('user_input_transcribed', onTranscript);
  return () => session.off('user_input_transcribed', onTranscript);
}
