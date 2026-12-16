/**
 * Human Micro-Speech Prosody & Natural Turn Texture (`HUMAN_MICRO_SPEECH_PROSODY`).
 *
 * Calibrates Ferni's outgoing conversational rhythm against the `vsHuman` human-conversation
 * baseline targets (`wordsPerTurn.p50: 12-24`, `questionEndRate <= 0.20`, organic spoken
 * phrasing, authentic Sonic-3 amusement on genuinely funny moments, and zero therapist tropes).
 *
 * - Keeps explicit list/explanation turns unconstrained (never clips helpful detail).
 * - On casual banter, steers replies into the natural 12-24 word conversational band (avoiding
 *   both stiff 75-word monologues AND overly clipped 4-word fragments).
 * - On playful/amusing caller turns (e.g., pet mishaps, jokes, caller laughter), permits one
 *   natural Sonic-3 `[laughter]` chuckle (automatically stripped from captions so
 *   `markupInCaptions` stays 0) and warm, witty personality per persona.
 * - Avoids ending every turn with a question (`questionEndRate <= 0.20`).
 *
 * @module agents/multi-agent/human-micro-speech
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export function humanMicroSpeechProsodyOn(env: Env = process.env): boolean {
  return flagOn('HUMAN_MICRO_SPEECH_PROSODY', env);
}

const EXPLICIT_LIST_OR_DETAIL_RE =
  /\b(three|four|five|list|steps|step\s+by\s+step|explain\s+in\s+detail|walk\s+me\s+through|give\s+me\s+(?:a\s+few|some|several)\s+ideas|compare|recipe)\b/i;

const TRAILING_TAG_SETUP_RE =
  /(?:this morning|last night|onto my \w+|all day|just now|a second ago|in the middle of|yesterday|earlier today)\.?$/i;

/** True when the caller explicitly requested a multi-item list or detailed explanation. */
export function callerRequestedDetail(transcript: string): boolean {
  return EXPLICIT_LIST_OR_DETAIL_RE.test(transcript);
}

/** True when a clause ends on a narrative setup phrase often followed by a short kicker ("Again.", "So, that was fun."). */
export function isTrailingTagSetupClause(transcript: string): boolean {
  return TRAILING_TAG_SETUP_RE.test(transcript.trim());
}

const PLAYFUL_OR_FUNNY_RE =
  /\b(?:cat|dog|puppy|kitten|biscuit|knocked|spilled|chewed|dead in the eye|mastermind|hilarious|funny|laugh|haha|ridiculous|disaster|chaos|plot twist|gremlin)\b/i;

const HEAVY_OR_TIRED_RE =
  /\b(?:long day|exhausted|drained|overwhelmed|deadline|stressed|burnt out|rough day|tired|hard week)\b/i;

const PERSONA_TEXTURE: Readonly<Record<string, string>> = {
  ferni: 'warm, dry-humored close friend — relaxed spoken cadence, never clinical',
  'maya-santos': 'expressive, affectionate storytelling rhythm with gentle warmth',
  'alex-chen': 'crisp, playful builder banter with grounded wit',
  'jordan-taylor': 'upbeat, quick-witted companion energy',
  'peter-john': 'calm, wry, observant conversational cadence',
  'nayan-patel': 'thoughtful, unhurried, quietly humorous rhythm',
};

export interface MicroSpeechDirective {
  readonly cue: string;
  readonly mood: 'playful' | 'heavy' | 'casual';
  readonly allowLaughterTag: boolean;
  readonly suppressTrailingQuestion: boolean;
}

/**
 * Build a concise, non-repetitive micro-speech calibration note for the current turn,
 * or null when the flag is off or the caller requested an explicit multi-item list/detail.
 */
export function buildHumanMicroSpeechDirective(params: {
  readonly personaId?: string;
  readonly transcript: string;
  readonly turnIndex: number;
  readonly callerLaughterDetected?: boolean;
  readonly recentQuestionEnded?: boolean;
  readonly env?: Env;
}): MicroSpeechDirective | null {
  if (!humanMicroSpeechProsodyOn(params.env ?? process.env)) return null;
  const clean = params.transcript.trim();
  if (!clean || callerRequestedDetail(clean)) return null;

  const isPlayful = Boolean(params.callerLaughterDetected) || PLAYFUL_OR_FUNNY_RE.test(clean);
  const isHeavy = !isPlayful && HEAVY_OR_TIRED_RE.test(clean);
  const mood: MicroSpeechDirective['mood'] = isPlayful ? 'playful' : isHeavy ? 'heavy' : 'casual';

  const voiceStyle = PERSONA_TEXTURE[params.personaId ?? 'ferni'] ?? PERSONA_TEXTURE.ferni;
  const suppressTrailingQuestion =
    Boolean(params.recentQuestionEnded) || params.turnIndex % 3 !== 1;
  const questionNote = suppressTrailingQuestion
    ? 'End on a natural observation or reaction rather than another question.'
    : 'At most one quick, natural follow-up question if it genuinely fits.';

  const microTexture =
    mood === 'playful'
      ? 'Genuinely funny moment: a brief natural [laughter] tag is welcome if it fits organically.'
      : mood === 'heavy'
        ? 'Heavy/tired moment: no therapist clichés, no bright pep — react like a real friend with relaxed spoken rhythm (an occasional natural "man," or brief mid-thought shift is fine).'
        : 'Natural spoken rhythm: occasional casual spoken phrasing ("I mean", "honestly", or a quick self-correction) when organic — never forced.';

  const cue =
    `Voice cadence (${voiceStyle}): aim for 12-22 natural spoken words (1-2 crisp sentences, not a lecture and not a 4-word stub). ` +
    `${microTexture} ${questionNote}`;

  return {
    cue,
    mood,
    allowLaughterTag: mood === 'playful',
    suppressTrailingQuestion,
  };
}
