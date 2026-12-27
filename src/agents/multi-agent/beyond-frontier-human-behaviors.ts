/**
 * Beyond-the-Frontier Human Behaviors & Conversational Presence Engine.
 *
 * Layered directly into `human-micro-speech.ts` when `LIVING_SONIC_TEXTURE=on` or
 * `HUMAN_MICRO_SPEECH_PROSODY=on` (100% Cartesia Sonic-3.6 + SSML, zero Gemini Live).
 *
 * Implements the highest-impact human behaviors missing from standard voice AIs:
 * 1. Extreme turn elasticity (1-5 word punches + intentional trail-offs).
 * 2. Acoustic-vs-text subtext reading ("totally fine" + quiet voice / long pause).
 * 3. Collaborative sentence completion on open word-search trail-offs.
 * 4. Genuine opinions, loving pushback & playful teasing (zero sycophancy).
 * 5. Sacred silence & emotional gravity on grief/heavy moments.
 * 6. Strict anti-fabrication guard (never invent personal pets/anecdotes; callback caller details).
 * 7. Unfinished-thread remembering across interrupted or deferred turns.
 *
 * @module agents/multi-agent/beyond-frontier-human-behaviors
 */

import type { Env } from '../../config/env-flag.js';
import { detectCrisis } from '../safety/crisis-guard.js';
import { naturalTransitionsOn } from './natural-transitions.js';

const DEFLECTION_RE =
  /\b(?:i'?m fine|it'?s fine|totally fine|it'?s whatever|no worries|i'?m good|doesn'?t matter|never ?mind|all good)\b/i;

const WORD_SEARCH_TRAIL_RE =
  /(?:\.\.\.|—)\s*$|\b(?:just kinda|kind of|sort of|like a|completely|totally|you know,? that|what'?s the word(?:\s+for)?|trying to|gonna|hold on)\s*[.,!?]*$/i;

const OPINION_OR_CHOICE_RE =
  /\b(?:what do you think|should i|gift ideas?|ideas? for|plan the|would she|would he|which one|or maybe|thinking about getting|buy her|buy him)\b/i;

const HIGH_IMPACT_PUNCH_RE =
  /\b(?:quit my job|got fired|cheated|proposed|said yes|crashed|blew up|no way|are you kidding|plot twist|dead in the eye|chose violence)\b/i;

const GRIEF_OR_HEAVY_RE =
  /\b(?:died|passed away|funeral|grief|grieving|cancer|hospital|put down|lost my|heartbroken|crying|tears|depressed|lonely|divorce|laid off|fired)\b/i;

interface UnfinishedThread {
  readonly snippet: string;
  readonly recordedAtTurn: number;
}

const unfinishedBySession = new Map<string, UnfinishedThread>();

/** Track a caller topic that got interrupted or deferred so Ferni can circle back naturally. */
export function recordUnfinishedThread(
  sessionId: string | undefined,
  snippet: string,
  turnIndex: number
): void {
  if (!sessionId) return;
  const clean = snippet.trim().slice(0, 90);
  if (clean.length < 8) return;
  unfinishedBySession.set(sessionId, { snippet: clean, recordedAtTurn: turnIndex });
}

/** Consume an unfinished thread once at least 2 turns have elapsed and the current turn is calm. */
function consumeUnfinishedThreadOnLull(
  sessionId: string | undefined,
  currentTurnIndex: number
): string | null {
  if (!sessionId) return null;
  const entry = unfinishedBySession.get(sessionId);
  if (!entry || currentTurnIndex - entry.recordedAtTurn < 2) return null;
  unfinishedBySession.delete(sessionId);
  return entry.snippet;
}

/** Clear unfinished-thread state when a call closes. */
export function cleanupBeyondFrontierBehaviors(sessionId: string): void {
  unfinishedBySession.delete(sessionId);
}

export interface BeyondFrontierContext {
  readonly sessionId?: string;
  readonly transcript: string;
  readonly mood: 'playful' | 'heavy' | 'casual';
  readonly turnIndex: number;
  readonly callerEnergyDb?: number;
  readonly pauseBeforeMs?: number;
  readonly env?: Env;
}

export interface BeyondFrontierCueResult {
  readonly mode:
    | 'sacred_silence_grief'
    | 'acoustic_subtext'
    | 'collaborative_completion'
    | 'short_punch'
    | 'opinion_pushback'
    | 'unfinished_thread'
    | 'honest_presence';
  readonly cue: string;
}

/** The default live-thinking note; NATURAL_TRANSITIONS quotes no pivot to copy (natural-transitions.ts). */
function livePresence(env: Env | undefined): string {
  const pivot = naturalTransitionsOn(env)
    ? 'now and then change course mid-thought the way people do when a better idea lands'
    : 'occasionally pivot mid-thought ("wait, actually,")';
  return `Live thinking: place any natural hesitation mid-sentence before a vivid word (not robotically at the start), and ${pivot}.`;
}

/**
 * Select the single highest-signal human behavior cue for the current turn.
 * Always keeps total prompt injection short (<= 2 concise lines) and strictly honest.
 */
export function buildBeyondFrontierHumanCue(
  ctx: BeyondFrontierContext
): BeyondFrontierCueResult | null {
  const clean = ctx.transcript.trim();
  const antiFabrication =
    'Never invent fake personal pets, childhood stories, or physical experiences as if you lived them; callback concrete details from their own words instead.';

  // 0. Yield completely to the safety kernel on crisis turns (no frontier cue or word cap).
  if (detectCrisis(clean).isCrisis) return null;

  // 1. Sacred silence & emotional gravity on non-crisis grief/loss (highest non-crisis priority).
  if (GRIEF_OR_HEAVY_RE.test(clean)) {
    return {
      mode: 'sacred_silence_grief',
      cue: `Sacred presence: drop the pep, skip problem-solving, and stay tiny and grounded (6-14 unhurried words like "Hey, I'm right here, take your time"). ${antiFabrication}`,
    };
  }

  // 2. Acoustic-vs-text subtext reading (grounded in real dBFS energy or long hesitation).
  const softVoice = typeof ctx.callerEnergyDb === 'number' && ctx.callerEnergyDb <= -30;
  const longHesitation = typeof ctx.pauseBeforeMs === 'number' && ctx.pauseBeforeMs >= 850;
  if (DEFLECTION_RE.test(clean) && (softVoice || longHesitation)) {
    return {
      mode: 'acoustic_subtext',
      cue: `Subtext read: they said "${clean}" softly or after a beat — gently name the mismatch like a close friend (e.g., "That totally fine sounded about twelve percent convincing"), zero therapist clichés. ${antiFabrication}`,
    };
  }

  // 3. Collaborative sentence completion when the caller trails off searching for a word.
  if (WORD_SEARCH_TRAIL_RE.test(clean) && clean.split(/\s+/).length >= 4) {
    return {
      mode: 'collaborative_completion',
      cue: `Collaborative finish: they trailed off mid-thought — softly offer a 2-to-4 word guess to finish their phrase and leave room for them to jump back in. ${antiFabrication}`,
    };
  }

  // 4. Naturally circle back to an unfinished/interrupted thread on a calm lull.
  const thread = consumeUnfinishedThreadOnLull(ctx.sessionId, ctx.turnIndex);
  if (thread && ctx.mood !== 'heavy') {
    return {
      mode: 'unfinished_thread',
      cue: `Unfinished thread: if it fits naturally, briefly circle back to "${thread}" like a friend who didn't forget. ${antiFabrication}`,
    };
  }

  // 5. Extreme turn elasticity — genuine 5-10 word punch on high-impact or concise early vents.
  // Do NOT override Turn 3+, where LIVING_SONIC_TEXTURE stretches out to 32-46 words for vsHuman p75.
  const words = clean.split(/\s+/).filter(Boolean).length;
  const conciseEmotionalBeat =
    !OPINION_OR_CHOICE_RE.test(clean) &&
    ((ctx.turnIndex === 1 && words <= 10) ||
      (ctx.turnIndex === 2 && words <= 12 && !clean.includes('?')));
  if (HIGH_IMPACT_PUNCH_RE.test(clean) || conciseEmotionalBeat) {
    return {
      mode: 'short_punch',
      cue: `Punchy human beat: keep this whole reply to 5-10 vivid spoken words (one crisp reaction or warm trail-off, zero follow-up question) so the conversation breathes. ${antiFabrication}`,
    };
  }

  // 6. Genuine opinions & playful pushback (never sycophantic).
  if (OPINION_OR_CHOICE_RE.test(clean)) {
    return {
      mode: 'opinion_pushback',
      cue: `Real friend stance: take a concrete opinionated pick or playfully push back on the safe cliché instead of politely agreeing with everything. ${antiFabrication}`,
    };
  }

  // 7. Default grounded presence + mid-sentence realization elasticity.
  return {
    mode: 'honest_presence',
    cue: `${livePresence(ctx.env)} ${antiFabrication}`,
  };
}
