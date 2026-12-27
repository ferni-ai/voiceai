/**
 * Human Delight, Persona-Unique Quirks & VAP Backchannel Valley Shield
 * (`HUMAN_DELIGHT_PRESENCE`, off by default).
 *
 * Bridges the gap between "passes metrics" and "genuinely makes people smile":
 * 1. Persona-specific humor, affectionate banter, and vivid micro-callbacks so every
 *    teammate feels unmistakably distinct.
 * 2. Joyful resonance on celebratory moments and gentle wry wit on everyday mishaps
 *    (never sycophantic, never therapist-scripted).
 * 3. Hard acoustic valley guard for live backchannels: refuses late pauses (> 420 ms)
 *    and imminent VAP turn-shifts so `bcSteppedOnRate` stays near zero.
 *
 * @module agents/multi-agent/human-delight-engine
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { isIncompleteMidThoughtClause } from '../../speech/turn-taking/index.js';
import { detectCrisis } from '../safety/crisis-guard.js';

function humanDelightPresenceOn(env: Env = process.env): boolean {
  return flagOn('HUMAN_DELIGHT_PRESENCE', env);
}

function microSpeechProsodyActive(env: Env): boolean {
  return (
    flagOn('LIVING_SONIC_TEXTURE', env) ||
    flagOn('HUMAN_MICRO_SPEECH_PROSODY', env) ||
    flagOn('SONIC_MICRO_DISFLUENCY', env)
  );
}

function isSparseHesitationTurn(turnIndex: number): boolean {
  return turnIndex === 2 || (turnIndex >= 5 && turnIndex % 3 === 2);
}

const CELEBRATION_RE =
  /\b(?:engaged|proposed|she said yes|he said yes|got the job|promoted|best news|won the|graduated|pregnant|new puppy|new kitten|bucket list|made my day|surprised me with)\b/i;

const GRIEF_OR_LOSS_RE =
  /\b(?:died|passed away|funeral|grief|grieving|cancer|hospital|put down|lost my|heartbroken|crying)\b/i;

const MAX_SAFE_BC_PAUSE_MS = 420;
const OPEN_CLAUSE_MAX_BC_PAUSE_MS = 430;
const PHRASE_BOUNDARY_RE = /[.!?,;:]["')\]]*\s*$/;

const PERSONA_DELIGHT_QUIRK: Readonly<Record<string, string>> = {
  ferni:
    'Add a touch of cozy mischief or a vivid little image — tease lightly when absurd, celebrate wholeheartedly on wins, and take a real opinionated friend stance.',
  'maya-santos':
    'Lean into bright, warm life-habits coaching energy — quick to celebrate wins ("Wait, no way," or "Aww,") and savor the human moment.',
  'alex-chen':
    'Use poised, calm communication-coach clarity with genuine warmth underneath — crisp supportive wit without rushing.',
  'jordan-taylor':
    'Bring playful creative spark — drop a quick unexpected metaphor or joyful riff that makes the caller grin.',
  'peter-john':
    'Bring upbeat, curious insights energy — quick to laugh at absurd patterns, sharp concrete takes with friendly warmth.',
  'nayan-patel':
    'Bring contemplative, mystical, direct charm — unhurried piercing insight with a light playful wink.',
};

export interface DelightCueInput {
  readonly personaId?: string;
  readonly mood: 'playful' | 'heavy' | 'casual';
  readonly turnIndex: number;
  readonly transcript: string;
  readonly env?: Env;
}

/**
 * Build a concise persona-unique delight & micro-quirk note when `HUMAN_DELIGHT_PRESENCE=on`.
 * Returns `null` on heavy/distressed turns (never force levity onto hard news) or when off.
 */
export function buildHumanDelightCue(input: DelightCueInput): string | null {
  const env = input.env ?? process.env;
  if (!humanDelightPresenceOn(env)) return null;
  if (
    input.mood === 'heavy' ||
    GRIEF_OR_LOSS_RE.test(input.transcript) ||
    detectCrisis(input.transcript, undefined, { env }).isCrisis
  ) {
    return null;
  }

  const quirk = PERSONA_DELIGHT_QUIRK[input.personaId ?? 'ferni'] ?? PERSONA_DELIGHT_QUIRK.ferni;
  const celebratory = CELEBRATION_RE.test(input.transcript);
  const wordCount = input.transcript.trim().split(/\s+/).filter(Boolean).length;
  if (
    isIncompleteMidThoughtClause(input.transcript) ||
    (input.turnIndex >= 2 && wordCount < 6 && !celebratory)
  ) {
    return null;
  }
  const thinkingBeat =
    input.turnIndex <= 1
      ? 'Keep the opening reaction crisp and unforced, matching the turn length budget.'
      : microSpeechProsodyActive(env) || !isSparseHesitationTurn(input.turnIndex)
        ? ''
        : 'Let one organic thinking beat ("hmm," "um," or "uh,") slip in naturally when reacting, honoring the turn length budget.';
  const beatSuffix = thinkingBeat ? ` ${thinkingBeat}` : '';
  if (celebratory) {
    return `Human delight: ${quirk} Share genuine joy over the specific detail they just shared.${beatSuffix}`;
  }
  if (input.turnIndex >= 2) {
    return `Human delight: ${quirk} Callback one concrete detail from what they told you so it feels like a real running conversation.${beatSuffix}`;
  }
  return `Human delight: ${quirk}${beatSuffix}`;
}

export interface BackchannelValleyGuardInput {
  readonly pauseMs: number;
  readonly vapTurnShiftImminent: boolean;
  readonly partialTranscript?: string;
  readonly env?: Env;
}

/**
 * Hard valley guard for live backchannel clips (`HUMAN_DELIGHT_PRESENCE=on`):
 * - Blocks clips firing after `310 ms` of silence (`270 ms` on open unpunctuated clauses)
 *   so clips land crisply inside the breath valley instead of stepping on the next sentence.
 * - Blocks clips when 50 Hz VAP predicts an imminent turn-shift (`pShift >= 0.55`).
 */
export function shouldAllowBackchannelInValley(input: BackchannelValleyGuardInput): {
  readonly allow: boolean;
  readonly reason: string;
} {
  if (!humanDelightPresenceOn(input.env)) {
    return { allow: true, reason: 'flag_off' };
  }
  if (input.vapTurnShiftImminent) {
    return { allow: false, reason: 'vap_turn_shift_imminent' };
  }
  const atBoundary = input.partialTranscript
    ? PHRASE_BOUNDARY_RE.test(input.partialTranscript)
    : false;
  const maxPause = atBoundary ? MAX_SAFE_BC_PAUSE_MS : OPEN_CLAUSE_MAX_BC_PAUSE_MS;
  if (input.pauseMs > maxPause) {
    return { allow: false, reason: 'pause_past_breath_valley' };
  }
  return { allow: true, reason: 'safe_breath_valley' };
}
