/**
 * Human Micro-Speech Prosody & Living Sonic-3 SSML Texture
 * (`HUMAN_MICRO_SPEECH_PROSODY` + `LIVING_SONIC_TEXTURE`).
 *
 * Calibrates Ferni's outgoing conversational rhythm against `vsHuman` targets
 * (`wordsPerTurn.p50: 12-24`, `p75: 30-60`, `questionEndRate <= 0.20`, natural Sonic-3
 * `[laughter]` on funny turns, organic micro-hesitations / self-repairs, and zero therapist
 * tropes) with distinct persona voice signatures.
 *
 * @module agents/multi-agent/human-micro-speech
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { isIncompleteMidThoughtClause } from '../../speech/turn-taking/index.js';
import { buildBeyondFrontierHumanCue } from './beyond-frontier-human-behaviors.js';
import { buildHumanDelightCue } from './human-delight-engine.js';
import {
  FERNI_TEXTURE_NO_STOCK,
  naturalTransitionsOn,
  transitionBeat,
} from './natural-transitions.js';

function humanMicroSpeechProsodyOn(env: Env = process.env): boolean {
  return flagOn('HUMAN_MICRO_SPEECH_PROSODY', env) || flagOn('LIVING_SONIC_TEXTURE', env);
}

const EXPLICIT_LIST_OR_DETAIL_RE =
  /\b(three|four|five|list|steps|step\s+by\s+step|explain\s+in\s+detail|walk\s+me\s+through|give\s+me\s+(?:a\s+few|some|several)\s+ideas|compare|recipe)\b/i;

const TRAILING_TAG_SETUP_RE =
  /(?:this morning|last night|onto my \w+|all day|just now|a second ago|in the middle of|yesterday|earlier today)\.?$/i;

const STORY_OPENER_SETUP_RE =
  /\b(?:have to tell you|gotta tell you|need to tell you|want to tell you|let me tell you|wait till you hear|guess what happened|you won't believe|so get this)\b/i;

/** True when the caller explicitly requested a multi-item list or detailed explanation. */
export function callerRequestedDetail(transcript: string): boolean {
  return EXPLICIT_LIST_OR_DETAIL_RE.test(transcript);
}

/** True when a clause opens a multi-sentence story ("So I have to tell you about my weekend."). */
export function isStoryOpenerClause(transcript: string): boolean {
  return STORY_OPENER_SETUP_RE.test(transcript.trim());
}

/** True when a clause ends on a narrative setup phrase or opens a story ("So I have to tell you about my weekend."). */
export function isTrailingTagSetupClause(transcript: string): boolean {
  const trimmed = transcript.trim();
  return TRAILING_TAG_SETUP_RE.test(trimmed) || STORY_OPENER_SETUP_RE.test(trimmed);
}

const PLAYFUL_OR_FUNNY_RE =
  /\b(?:knocked|spilled|chewed|dead in the eye|right in the eye|looked me|on purpose|chose violence|plotting|mastermind|hilarious|funny|laugh|haha|ridiculous|disaster|chaos|plot twist|gremlin)\b/i;

const HEAVY_OR_TIRED_RE =
  /\b(?:long day|exhausted|drained|overwhelmed|deadline|stressed|burnt out|rough day|tired|hard week|died|passed away|funeral|grief|grieving|cancer|hospital|sick|put down|lost my|heartbroken|crying|tears|depressed|lonely|divorce|laid off|fired)\b/i;

const PERSONA_TEXTURE: Readonly<Record<string, string>> = {
  ferni:
    'warm, wry close friend — relaxed spoken cadence, dry humor, natural "honestly," or "I mean," beats, never clinical',
  'maya-santos':
    'warm, upbeat life-habits coach — lively emotional warmth, quick to celebrate tiny wins, vivid encouraging imagery',
  'alex-chen':
    'calm, sharp communication coach and chief of staff — poised efficiency with genuine warmth underneath, crisp clarity',
  'jordan-taylor':
    'upbeat, spontaneous creative companion — quick-witted playful energy, expressive rhythm, zero stiff phrasing',
  'peter-john':
    'curious, upbeat insights quant — quick to laugh, sharp concrete observations, energetic friendly banter',
  'nayan-patel':
    'contemplative, mystical, direct advisor — unhurried steady cadence, piercing calm insight with a playful wink',
};

export interface MicroSpeechDirective {
  readonly cue: string;
  readonly mood: 'playful' | 'heavy' | 'casual';
  readonly allowLaughterTag: boolean;
  readonly suppressTrailingQuestion: boolean;
}

function allowHesitationPromptOnTurn(turnIndex: number, clean: string, env: Env): boolean {
  const wordCount = clean.split(/\s+/).filter(Boolean).length;
  if (wordCount < 6 || isIncompleteMidThoughtClause(clean)) return false;
  if (flagOn('SONIC_MICRO_DISFLUENCY', env)) return false;
  if (turnIndex === 2) return true;
  if (turnIndex === 3 && !flagOn('HUMAN_DELIGHT_PRESENCE', env)) return true;
  return turnIndex >= 5 && turnIndex % 3 === 2;
}

function resolveMicroTexture(
  mood: MicroSpeechDirective['mood'],
  livingTexture: boolean,
  turnIndex: number,
  allowHesitation: boolean,
  { fragmented, natural }: { readonly fragmented: boolean; readonly natural: boolean }
): string {
  const repairBeat = natural
    ? transitionBeat(allowHesitation)
    : allowHesitation
      ? 'Include one brief natural spoken hesitation ("uh," or "um,") and a light comma self-repair ("I mean,", "wait, no,", or "well, actually,") using plain commas (never em-dashes).'
      : turnIndex >= 2 && !fragmented
        ? 'Keep phrasing completely natural and spoken — an occasional light comma self-repair ("I mean," or "well, actually,") is welcome when organic, using plain commas (never em-dashes) without extra filler words.'
        : 'Keep phrasing completely natural and spoken (plain commas, never em-dashes).';
  if (mood === 'playful') {
    return livingTexture
      ? `Genuinely funny moment: open with a brief audible chuckle using [laughter] followed by a space and capitalized word (never put a comma after [laughter], and jump straight into your reaction without stock filler interjections like "Oh,", "Yeah,", or "Hmm,"). ${repairBeat}`
      : 'Genuinely funny moment: a brief natural [laughter] tag is welcome if it fits organically.';
  }
  if (mood === 'heavy') {
    return livingTexture
      ? `Heavy/tired moment: no therapist clichés, no bright pep — react like a real friend. ${repairBeat}`
      : 'Heavy/tired moment: no therapist clichés, no bright pep — react like a real friend with relaxed spoken rhythm.';
  }
  if (livingTexture)
    return `Natural spoken rhythm: sound like a friend thinking out loud. ${repairBeat}`;
  return natural
    ? `Natural spoken rhythm: sound like a friend thinking out loud, never forced. ${repairBeat}`
    : 'Natural spoken rhythm: occasional casual spoken phrasing ("I mean", "honestly", or a quick self-correction) when organic — never forced.';
}

function resolveMood(
  transcript: string,
  callerLaughterDetected?: boolean
): MicroSpeechDirective['mood'] {
  // Grief/heavy/crisis content ALWAYS overrides playful keywords (e.g. "My dog died").
  if (HEAVY_OR_TIRED_RE.test(transcript)) return 'heavy';
  if (callerLaughterDetected || PLAYFUL_OR_FUNNY_RE.test(transcript)) return 'playful';
  return 'casual';
}

function resolveElasticLength(
  livingTexture: boolean,
  turnIndex: number,
  mood: MicroSpeechDirective['mood'],
  len: number
): string {
  if (livingTexture && turnIndex >= 3) {
    if (turnIndex >= 4 && turnIndex % 2 === 0 && mood !== 'playful') {
      return 'aim for 8-13 natural spoken words (one crisp, witty reaction — vary your pace like a real friend)';
    }
    return 'OVERRIDE general brevity on this turn — stretch out to 32-46 natural spoken words across 2-3 relaxed sentences (add a vivid personal take, concrete callback, or playful riff — do NOT stop after one short sentence, never a stiff lecture)';
  }
  if (livingTexture && turnIndex === 2 && (mood === 'playful' || len >= 40)) {
    return 'aim for 16-24 natural spoken words (1-2 lively sentences with a sharp playful take — do NOT stop at a 7-word quip, never a stiff lecture)';
  }
  if (livingTexture && turnIndex <= 1) {
    return 'SHORT punchy reaction — STRICTLY 7-11 natural spoken words (one crisp warm sentence, do NOT ramble past 11 words)';
  }
  return 'aim for 12-20 natural spoken words (1-2 crisp sentences, not a lecture and not a 4-word stub)';
}

/**
 * Build a concise, non-repetitive micro-speech calibration note for the current turn,
 * or null when flags are off or the caller requested an explicit multi-item list/detail.
 */
export function buildHumanMicroSpeechDirective(params: {
  readonly sessionId?: string;
  readonly personaId?: string;
  readonly transcript: string;
  readonly turnIndex: number;
  readonly callerLaughterDetected?: boolean;
  readonly recentQuestionEnded?: boolean;
  readonly callerEnergyDb?: number;
  readonly pauseBeforeMs?: number;
  readonly env?: Env;
}): MicroSpeechDirective | null {
  const env = params.env ?? process.env;
  if (!humanMicroSpeechProsodyOn(env)) return null;
  const clean = params.transcript.trim();
  if (!clean || callerRequestedDetail(clean)) return null;

  const livingTexture = flagOn('LIVING_SONIC_TEXTURE', env);
  const mood = resolveMood(clean, params.callerLaughterDetected);
  const ferniTexture = naturalTransitionsOn(env) ? FERNI_TEXTURE_NO_STOCK : PERSONA_TEXTURE.ferni;
  const ownTexture =
    params.personaId === 'ferni' ? undefined : PERSONA_TEXTURE[params.personaId ?? ''];
  const voiceStyle = ownTexture ?? ferniTexture;
  const suppressTrailingQuestion =
    Boolean(params.recentQuestionEnded) || params.turnIndex % 3 !== 1;
  const questionNote = suppressTrailingQuestion
    ? 'End on a natural observation or reaction rather than another question.'
    : 'At most one quick, natural follow-up question if it genuinely fits.';
  const elasticLength = resolveElasticLength(livingTexture, params.turnIndex, mood, clean.length);
  const delightNote = buildHumanDelightCue({
    personaId: params.personaId,
    mood,
    turnIndex: params.turnIndex,
    transcript: clean,
    env,
  });
  const beyondFrontier = buildBeyondFrontierHumanCue({
    sessionId: params.sessionId,
    transcript: clean,
    mood,
    turnIndex: params.turnIndex,
    callerEnergyDb: params.callerEnergyDb,
    pauseBeforeMs: params.pauseBeforeMs,
    env,
  });
  const wordCount = clean.split(/\s+/).filter(Boolean).length;
  const fragmented = wordCount < 6 || isIncompleteMidThoughtClause(clean);
  const allowHesitation = allowHesitationPromptOnTurn(params.turnIndex, clean, env);
  const baseCue = `Voice cadence (${voiceStyle}): ${elasticLength}. ${resolveMicroTexture(mood, livingTexture, params.turnIndex, allowHesitation, { fragmented, natural: naturalTransitionsOn(env) })} ${questionNote}`;
  const cue = [baseCue, beyondFrontier?.cue, delightNote].filter(Boolean).join(' ');
  return { cue, mood, allowLaughterTag: mood === 'playful', suppressTrailingQuestion };
}
