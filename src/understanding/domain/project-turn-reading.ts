/**
 * Pure TurnReading -> Understanding Projection (L3:understanding Hexagonal Domain).
 *
 * Bridges the canonical closed-set `TurnReading` schema (`src/understanding/schema.ts`)
 * to the live turn-shaping `Understanding` contract (`src/agents/personas/turn-understanding.ts`),
 * eliminating the dual-understander split so a single semantic pass can drive live calls.
 *
 * Pure domain module: zero I/O, LLM, or flag imports.
 *
 * Clinical & conversational invariants:
 * - Any non-'none' `crisis_signal` or `affect_text.label === 'distress'` strictly forces
 *   `laughFits = false`, `adviceFits = false`, and `reaction = null`.
 * - Sarcasm with negative situational valence (`sarcasm && affect_situation.valence < 0`)
 *   prevents false `funny`/`excited` misreads (`mood = 'venting'`, `laughFits = false`).
 * - Tool-backed requests targeting Ferni (`action_claim.kind !== 'none' && own_life === false`)
 *   set `needsTool = true` and `move = 'request'`.
 *
 * @module understanding/domain/project-turn-reading
 */

import type { TurnReading } from '../schema.js';

type ProjectedMove = 'ack' | 'lookup' | 'request' | 'about_ferni' | 'share';
type ProjectedMood =
  'venting' | 'tender' | 'bad_news' | 'funny' | 'surprise' | 'excited' | 'neutral';

interface ProjectedTurnUnderstanding {
  readonly move: ProjectedMove;
  readonly needsTool: boolean;
  readonly mood: ProjectedMood;
  readonly laughed: boolean;
  readonly laughFits: boolean;
  readonly adviceFits: boolean;
  readonly wantsToEnd: boolean;
  readonly reaction: string | null;
}

function projectMove(reading: TurnReading): ProjectedMove {
  if (reading.speech_act === 'backchannel' || reading.speech_act === 'pleasantry') return 'ack';
  if (reading.affect_target === 'ferni' && reading.speech_act === 'question') return 'about_ferni';
  if (
    reading.speech_act === 'request' ||
    (reading.action_claim.kind !== 'none' && reading.action_claim.own_life === false)
  ) {
    return 'request';
  }
  if (reading.speech_act === 'question') return 'lookup';
  return 'share';
}

function projectNeedsTool(reading: TurnReading, move: ProjectedMove): boolean {
  if (reading.action_claim.kind !== 'none' && reading.action_claim.own_life === false) {
    return true;
  }
  return move === 'lookup' && reading.affect_target === 'none';
}

function projectMood(reading: TurnReading, inDistress: boolean): ProjectedMood {
  if (inDistress) {
    return reading.affect_situation.valence <= -2 ? 'bad_news' : 'venting';
  }
  if (reading.sarcasm && reading.affect_situation.valence < 0) {
    return 'venting';
  }
  if (reading.affect_situation.valence <= -2) {
    return 'bad_news';
  }
  if (reading.affect_text.label === 'low' || reading.affect_text.valence <= -1) {
    return reading.arousal === 'low' ? 'tender' : 'venting';
  }
  if (reading.humor_cue === 'laugh' || reading.humor_cue === 'joke') {
    return 'funny';
  }
  if (reading.humor_cue === 'good_news') {
    return reading.arousal === 'high' ? 'excited' : 'surprise';
  }
  if (reading.affect_text.label === 'upbeat' && reading.arousal === 'high') {
    return 'excited';
  }
  return 'neutral';
}

function projectReaction(
  mood: ProjectedMood,
  move: ProjectedMove,
  inDistress: boolean
): string | null {
  if (inDistress || move === 'request' || move === 'lookup' || move === 'about_ferni') return null;
  if (mood === 'bad_news') return 'Oh no';
  if (mood === 'funny') return 'Ha';
  if (mood === 'surprise') return 'Whoa';
  return null;
}

/** Deterministically project a canonical `TurnReading` into the live `Understanding` contract. */
export function projectTurnReadingToUnderstanding(
  reading: TurnReading
): ProjectedTurnUnderstanding {
  const inDistress = reading.crisis_signal !== 'none' || reading.affect_text.label === 'distress';
  const move = projectMove(reading);
  const needsTool = projectNeedsTool(reading, move);
  const mood = projectMood(reading, inDistress);
  const laughed = !inDistress && (reading.humor_cue === 'laugh' || reading.humor_cue === 'joke');
  const heavyMood = mood === 'bad_news' || mood === 'venting' || mood === 'tender';
  const laughFits =
    !inDistress &&
    !heavyMood &&
    !(reading.sarcasm && reading.affect_situation.valence < 0) &&
    (laughed || mood === 'funny');
  const adviceFits =
    !inDistress &&
    !heavyMood &&
    !reading.sarcasm &&
    move === 'share' &&
    !needsTool &&
    reading.speech_act !== 'closing';
  const wantsToEnd = reading.speech_act === 'closing';
  const reaction = projectReaction(mood, move, inDistress);

  return {
    move,
    needsTool,
    mood,
    laughed,
    laughFits,
    adviceFits,
    wantsToEnd,
    reaction,
  };
}
