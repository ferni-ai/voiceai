/**
 * Zero-Latency Cartesia Sonic-3.6 Human Micro-Prosody & Spontaneous Delight
 * (`SONIC_MICRO_DISFLUENCY`, off by default).
 *
 * Weaves budgeted thinking beats (`1.5-3.2/100w`), persona-tuned Sonic-3.6 laughter
 * (`"[laughter] Haha, "` / `"[laughter] Heh, "`), and comma self-repairs (`"I mean, "`)
 * into eligible casual/playful turns with 0 caption markup leaks and 0 extra latency.
 * Strictly fails closed on crisis, heavy/distressed, tool-call, closing, or short turns.
 *
 * @module agents/multi-agent/sonic-micro-disfluency
 */

import {
  ReadableStream,
  type ReadableStreamDefaultController,
  type ReadableStreamDefaultReader,
} from 'node:stream/web';
import { flagOn, type Env } from '../../config/env-flag.js';
import { isHeavyMoment } from '../../speech/adaptive-ssml/index.js';
import { isIncompleteMidThoughtClause } from '../../speech/turn-taking/index.js';
import { mainLaneRequired } from '../model-provider/lane-request.js';
import { callerCue, laughCapOn, recordLaugh } from '../personas/laugh-ledger.js';
import { contentOf, hasToolCall, type ReplyChunk } from '../personas/reply-chunks.js';
import {
  answersCaller,
  continuationAfterBeat,
  naturalTransitionsOn,
  opensCanned,
  startDue,
  takesThought,
} from './natural-transitions.js';
import { personaMicroSpeechProfile } from './persona-micro-speech-profiles.js';
import { TURN_CONTEXT_HEADER } from './turn-context-header.js';

const MAX_SESSIONS = 256;
const MAX_LAUGHS_PER_SESSION = 3;
const LAUGH_COOLDOWN_TURNS = 2;

const HEAVY_OR_CRISIS_RE =
  /\b(?:died|passed away|funeral|grief|hospital|cancer|depressed|panic attack|crying|heartbroken|divorce|fired|laid off|terrible news|bad news|emergency|exhausted|overwhelmed|stressed|rough day|hard week)\b/i;
const PLAYFUL_CUE_RE =
  /\b(?:haha+|heh|lol|hilarious|funny|laugh|ridiculous|chaos|gremlin|plotting|mastermind|dead in the eye|right in the eye|looked me|on purpose|chose violence|knocked|spilled|chewed|biscuit|plot twist|absurd|no way)\b/i;
const CLOSING_RE =
  /\b(?:bye(?:-bye)?|goodbye|good ?night|talk (?:to you )?(?:soon|later)|take care|gotta go|got to go|catch you later|let you go)\b/i;
const ALREADY_FILLED_RE = /\b(?:uh|um|uhm|erm|er)\b/i;
const FILLED_PAUSE_GLOBAL_RE = /\b(?:uh|um|uhm|erm|er)\b/gi;
const ALREADY_LAUGH_RE = /\[laughter\]|\b(?:haha+|ha|heh|hah)\b/i;
const ALREADY_REPAIR_RE =
  /\b(?:i mean|wait,? (?:no|actually)|or,? (?:actually|rather)|well,? actually)\b/i;
const INTERJECTION_OPENER_RE =
  /^(?:ugh+|ah+|aww+|oof|yikes|heh|haha+|whoa|huh|mm+|hmm+|oh\s+(?:no|man|wow|god|gosh|yeah|wait|boy|geez))\b/i;
const REACTION_OPENER_RE =
  /^(Oh(?:\s+(?:man|no|yeah|boy|gosh))?|Wait|Honestly|Yeah|Yep|Well|Okay|Man|Whoa|Wow|Ugh+|Ah+|Aw+|Hmm+|Mm+|Seriously|Nice)(,\s+)(.+)$/;
const LEADING_TAG_PREFIX_RE = /^((?:\[[^\]]+\]|<[^>]+>)\s+)(.+)$/;
const LOWERCASE_SAFE_RE =
  /^(That(?:'s|\b)|This\b|It(?:'s|\b)|She(?:'s|\b)|He(?:'s|\b)|They(?:'re|\b)|You(?:'re|\b)|We(?:'re|\b)|The\b|A\b|My\b|Your\b|There(?:'s|\b)|Here(?:'s|\b)|Honestly\b|Totally\b|Definitely\b|Sounds\b|Classic\b)/;

interface SessionProsodyState {
  turns: number;
  totalWords: number;
  filledCount: number;
  laughCount: number;
  repairCount: number;
  lastFilledTurn: number;
  lastLaughTurn: number;
  lastRepairTurn: number;
  /** The last reply that opened on a reaction or filler (NATURAL_TRANSITIONS). */
  lastCannedTurn: number;
  usedStockOpeners: Set<string>;
}

const sessionStates = new Map<string, SessionProsodyState>();

/** Clear per-session micro-disfluency state when a call closes. */
export function cleanupSonicMicroDisfluencySession(sessionId: string): void {
  sessionStates.delete(sessionId);
}

function getSessionState(sessionId: string): SessionProsodyState {
  let st = sessionStates.get(sessionId);
  if (!st) {
    if (sessionStates.size >= MAX_SESSIONS) {
      const oldest = sessionStates.keys().next().value;
      if (oldest !== undefined) sessionStates.delete(oldest);
    }
    st = {
      turns: 0,
      totalWords: 0,
      filledCount: 0,
      laughCount: 0,
      repairCount: 0,
      lastFilledTurn: -Infinity,
      lastLaughTurn: -Infinity,
      lastRepairTurn: -Infinity,
      lastCannedTurn: -Infinity,
      usedStockOpeners: new Set<string>(),
    };
    sessionStates.set(sessionId, st);
  }
  return st;
}

interface ChatItemLike {
  readonly type?: string;
  readonly role?: string;
  readonly textContent?: string;
}

function latestCallerUtterance(chatCtx: { items: readonly unknown[] }): string {
  const items = chatCtx.items as readonly ChatItemLike[];
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.type !== 'message') continue;
    if (item.role === 'assistant') break;
    const text = (item.textContent ?? '').split('\n')[0].trim();
    if (item.role === 'user' && text && !text.startsWith(TURN_CONTEXT_HEADER)) return text;
  }
  return '';
}

function lowerContinuation(text: string): string {
  const trimmed = text.trimStart();
  if (!trimmed || !LOWERCASE_SAFE_RE.test(trimmed)) return trimmed;
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

function countWords(text: string): number {
  const clean = text.replace(/<[^>]+>|\[[^\]]*\]/g, ' ').trim();
  return clean ? clean.split(/\s+/).length : 0;
}

function countFilledPauses(text: string): number {
  const clean = text.replace(/<[^>]+>|\[[^\]]*\]/g, ' ');
  return clean.match(FILLED_PAUSE_GLOBAL_RE)?.length ?? 0;
}

function isFragmentedCallerTurn(callerWords: string): boolean {
  return countWords(callerWords) < 6 || isIncompleteMidThoughtClause(callerWords);
}

function recordStreamText(state: SessionProsodyState, text: string): void {
  state.totalWords += countWords(text);
  const filled = countFilledPauses(text);
  if (filled > 0) {
    state.filledCount += filled;
    state.lastFilledTurn = state.turns;
  }
}

interface TextureInput {
  readonly sessionId: string;
  readonly leadSpace: string;
  readonly trimmed: string;
  readonly callerWords: string;
  readonly personaId: string;
  readonly state: SessionProsodyState;
  readonly env: Env;
}

function maybeLaughter({
  sessionId,
  leadSpace,
  trimmed,
  callerWords,
  personaId,
  state,
  env,
}: TextureInput): string | null {
  const eligible =
    state.laughCount < MAX_LAUGHS_PER_SESSION &&
    state.turns - state.lastLaughTurn >= LAUGH_COOLDOWN_TURNS &&
    !ALREADY_LAUGH_RE.test(trimmed) &&
    PLAYFUL_CUE_RE.test(callerWords) &&
    (!laughCapOn(env) || callerCue(callerWords));
  if (!eligible) return null;
  state.laughCount += 1;
  state.lastLaughTurn = state.turns;
  if (laughCapOn(env)) recordLaugh(sessionId);
  const { laughPrefix } = personaMicroSpeechProfile(personaId, env);
  return `${leadSpace}${laughPrefix}${lowerContinuation(trimmed)}`;
}

/**
 * NATURAL_TRANSITIONS=on: what follows the beat, or null for no beat. Never stacked on a
 * lead-in, before a goodbye, or in front of a capital (natural-transitions.ts).
 */
function naturalBeatRest(
  state: SessionProsodyState,
  callerWords: string,
  trimmed: string
): string | null {
  const due = startDue(state.turns, state.lastCannedTurn) && takesThought(callerWords, trimmed);
  return due ? continuationAfterBeat(trimmed) : null;
}

function maybeThinkingBeat({
  leadSpace,
  trimmed,
  callerWords,
  personaId,
  state,
  env,
}: TextureInput): string | null {
  if (isFragmentedCallerTurn(callerWords)) return null;
  const profile = personaMicroSpeechProfile(personaId, env);
  if (profile.fillers.length === 0 || profile.targetFilledPer100W <= 0) return null;
  const delightOrMicro =
    flagOn('HUMAN_DELIGHT_PRESENCE', env) ||
    flagOn('LIVING_SONIC_TEXTURE', env) ||
    flagOn('HUMAN_MICRO_SPEECH_PROSODY', env);
  const cooldown = delightOrMicro
    ? Math.max(3, profile.filledCooldownTurns)
    : profile.filledCooldownTurns;
  const projectedRate = ((state.filledCount + 1) / Math.max(40, state.totalWords + 12)) * 100;
  const eligible =
    state.turns - state.lastFilledTurn >= cooldown &&
    projectedRate <= profile.targetFilledPer100W &&
    !ALREADY_FILLED_RE.test(trimmed) &&
    !ALREADY_REPAIR_RE.test(trimmed) &&
    !INTERJECTION_OPENER_RE.test(trimmed);
  if (!eligible) return null;
  const filler = profile.fillers[state.filledCount % profile.fillers.length];
  const opened = `${leadSpace}${filler.charAt(0).toUpperCase() + filler.slice(1)}, `;
  if (naturalTransitionsOn(env)) {
    const rest = naturalBeatRest(state, callerWords, trimmed);
    return rest === null ? null : `${opened}${rest}`;
  }
  const match = REACTION_OPENER_RE.exec(trimmed);
  if (match) return `${leadSpace}${match[1]}, ${filler}, ${lowerContinuation(match[3])}`;
  return `${opened}${lowerContinuation(trimmed)}`;
}

function maybeSelfRepair({
  leadSpace,
  trimmed,
  callerWords,
  personaId,
  state,
  env,
}: TextureInput): string | null {
  if (isFragmentedCallerTurn(callerWords)) return null;
  // A repair glued onto the front of a reply repairs nothing: "I mean, If we're calling him".
  if (naturalTransitionsOn(env)) return null;
  const profile = personaMicroSpeechProfile(personaId, env);
  if (profile.repairs.length === 0) return null;
  const eligible =
    state.turns >= 2 &&
    state.turns - state.lastRepairTurn >= profile.repairCooldownTurns &&
    !ALREADY_REPAIR_RE.test(trimmed);
  if (!eligible) return null;
  const repair = profile.repairs[state.repairCount % profile.repairs.length];
  state.repairCount += 1;
  state.lastRepairTurn = state.turns;
  const match = REACTION_OPENER_RE.exec(trimmed);
  if (match) return `${leadSpace}${match[1]}, ${repair}${lowerContinuation(match[3])}`;
  const capitalized = repair.charAt(0).toUpperCase() + repair.slice(1);
  return `${leadSpace}${capitalized}${lowerContinuation(trimmed)}`;
}

function canonicalOpenerKey(raw: string): string {
  const lower = raw.toLowerCase().trim();
  if (/^oh(?:\s|$)/.test(lower)) return 'oh';
  if (/^(?:hmm+|mm+)$/.test(lower)) return 'hmm';
  if (/^(?:yeah|yep)$/.test(lower)) return 'yeah';
  if (/^(?:ugh+|ah+|aw+|wow|whoa)$/.test(lower)) return 'interjection';
  return lower;
}

function dedupeRepeatedStockOpener(
  trimmed: string,
  state: SessionProsodyState,
  callerWords: string,
  env: Env
): string {
  const match = REACTION_OPENER_RE.exec(trimmed);
  if (!match) return trimmed;
  if (naturalTransitionsOn(env)) {
    if (answersCaller(match[1], callerWords)) return trimmed;
    if (!startDue(state.turns, state.lastCannedTurn)) {
      const plain = match[3].charAt(0).toUpperCase() + match[3].slice(1);
      return dedupeRepeatedStockOpener(plain, state, callerWords, env);
    }
  }
  const openerKey = canonicalOpenerKey(match[1]);
  const rest = match[3].trimStart();
  if (!rest) return trimmed;
  if (state.usedStockOpeners.has(openerKey)) {
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  state.usedStockOpeners.add(openerKey);
  return trimmed;
}

function applyOpeningMicroTexture(
  sessionId: string,
  text: string,
  callerWords: string,
  personaId: string,
  state: SessionProsodyState,
  env: Env
): string {
  const trimmedRaw = text.trimStart();
  if (!trimmedRaw) return text;
  const leadSpace = text.slice(0, text.length - trimmedRaw.length);
  const tagMatch = LEADING_TAG_PREFIX_RE.exec(trimmedRaw);
  if (tagMatch) {
    // v38/v50: Deduplicate stock openers behind leading tags; if the leading tag is only
    // an SSML prosody tag (`<emotion>`/`<speed>`) rather than `[laughter]`, still allow
    // budgeted micro-texture on the spoken body.
    const leadingTag = tagMatch[1];
    const dedupedBody = dedupeRepeatedStockOpener(tagMatch[2], state, callerWords, env);
    if (
      leadingTag.trimStart().startsWith('<') &&
      !CLOSING_RE.test(dedupedBody) &&
      countWords(dedupedBody) >= 3
    ) {
      const taggedInput: TextureInput = {
        sessionId,
        leadSpace: `${leadSpace}${leadingTag}`,
        trimmed: dedupedBody,
        callerWords,
        personaId,
        state,
        env,
      };
      return (
        maybeLaughter(taggedInput) ??
        maybeThinkingBeat(taggedInput) ??
        maybeSelfRepair(taggedInput) ??
        `${leadSpace}${leadingTag}${dedupedBody}`
      );
    }
    return `${leadSpace}${leadingTag}${dedupedBody}`;
  }
  if (trimmedRaw.startsWith('<') || trimmedRaw.startsWith('[')) return text;
  if (CLOSING_RE.test(trimmedRaw) || countWords(trimmedRaw) < 3) return text;
  const trimmed = dedupeRepeatedStockOpener(trimmedRaw, state, callerWords, env);
  const input: TextureInput = {
    sessionId,
    leadSpace,
    trimmed,
    callerWords,
    personaId,
    state,
    env,
  };
  return (
    maybeLaughter(input) ??
    maybeThinkingBeat(input) ??
    maybeSelfRepair(input) ??
    `${leadSpace}${trimmed}`
  );
}

function replaceChunkText(chunk: ReplyChunk, nextText: string): ReplyChunk {
  if (typeof chunk === 'string') return nextText;
  const c = chunk as { delta?: { content?: string } };
  return { ...c, delta: { ...c.delta, content: nextText } };
}

function createMicroDisfluencyStream(
  sessionId: string,
  reader: ReadableStreamDefaultReader<ReplyChunk>,
  callerWords: string,
  personaId: string,
  state: SessionProsodyState,
  env: Env
): ReadableStream<ReplyChunk> {
  let openingDone = false;
  let pendingChunks: ReplyChunk[] = [];
  let pendingText = '';

  const flushPending = (
    controller: ReadableStreamDefaultController<ReplyChunk>,
    applyTexture: boolean
  ): void => {
    if (pendingChunks.length === 0) return;
    if (applyTexture && pendingText.trim()) {
      const updated = applyOpeningMicroTexture(
        sessionId,
        pendingText,
        callerWords,
        personaId,
        state,
        env
      );
      recordStreamText(state, updated);
      if (opensCanned(updated)) state.lastCannedTurn = state.turns;
      controller.enqueue(replaceChunkText(pendingChunks[0], updated));
    } else {
      recordStreamText(state, pendingText);
      for (const c of pendingChunks) controller.enqueue(c);
    }
    pendingChunks = [];
    pendingText = '';
    openingDone = true;
  };

  return new ReadableStream<ReplyChunk>({
    async pull(controller) {
      for (;;) {
        // eslint-disable-next-line no-await-in-loop -- streaming reader pull loop
        const { done, value } = await reader.read();
        if (done) {
          flushPending(controller, !openingDone);
          controller.close();
          return;
        }
        const text = hasToolCall(value) ? undefined : contentOf(value);
        if (text === undefined) {
          if (!openingDone) flushPending(controller, false);
          controller.enqueue(value);
          return;
        }
        if (openingDone) {
          recordStreamText(state, text);
          controller.enqueue(value);
          return;
        }
        pendingChunks.push(value);
        pendingText += text;
        const spokenPending = pendingText.replace(/<[^>]+>|\[[^\]]*\]/g, ' ').trim();
        if (countWords(pendingText) >= 3 || spokenPending.length >= 20) {
          flushPending(controller, true);
          return;
        }
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
    },
  });
}

function isReadableChunkStream(value: unknown): value is ReadableStream<ReplyChunk> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getReader' in value &&
    typeof (value as { getReader?: unknown }).getReader === 'function'
  );
}

/**
 * Wrap an LLM reply stream with budgeted, zero-latency Cartesia Sonic-3.6 micro-prosody
 * when `SONIC_MICRO_DISFLUENCY=on`. Passes through untouched when off or on heavy/crisis turns.
 */
export function withSonicMicroDisfluency<T>(
  stream: T,
  chatCtx: { items: readonly unknown[] },
  sessionId: string | undefined,
  personaId = 'ferni',
  env: Env = process.env
): T {
  if (!isReadableChunkStream(stream) || !sessionId || !flagOn('SONIC_MICRO_DISFLUENCY', env)) {
    return stream;
  }
  if (mainLaneRequired(chatCtx)) return stream;
  const callerWords = latestCallerUtterance(chatCtx);
  if (!callerWords || HEAVY_OR_CRISIS_RE.test(callerWords) || isHeavyMoment([callerWords])) {
    return stream;
  }
  const state = getSessionState(sessionId);
  state.turns += 1;
  return createMicroDisfluencyStream(
    sessionId,
    stream.getReader(),
    callerWords,
    personaId,
    state,
    env
  ) as T;
}
