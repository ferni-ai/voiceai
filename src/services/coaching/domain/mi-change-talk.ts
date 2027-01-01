/**
 * A Motivational Interviewing note for this reply, from the caller's own words.
 *
 * It reads the turn with the one MI pattern set (therapeutic-frameworks/motivational-interviewing.ts:
 * detectChangeTalk, detectSustainTalk) and picks a short instruction for the reply. A turn with both
 * change talk and sustain talk gets no note: those patterns overlap ("I can't" reads as both), so a
 * mixed read is left to the turn's own shaping. Crisis risk always wins: no note at all.
 *
 * @module services/coaching/domain/mi-change-talk
 */

import {
  detectChangeTalk,
  detectSustainTalk,
} from '../../therapeutic-frameworks/motivational-interviewing.js';
import type { ChangeTalk } from '../../therapeutic-frameworks/types.js';

type MiStrategy = 'evoke_change_talk' | 'affirm_taking_steps' | 'reflect_sustain_talk';

interface MiCoachingInput {
  readonly utterance: string;
  readonly crisisActive?: boolean;
}

interface MiCoachingCue {
  readonly stance: 'change_talk' | 'sustain_talk';
  readonly strategy: MiStrategy;
  readonly changeTalk: readonly ChangeTalk[];
  readonly hint: string;
}

const CUE_HINTS: Record<MiStrategy, string> = {
  affirm_taking_steps:
    'The caller named real action or commitment. Affirm the specific agency they just showed in plain words without overpraising, and ask what would help them protect that momentum.',
  evoke_change_talk:
    'The caller voiced their own motivation to change. Do not jump in with a checklist. Reflect their desire or reason briefly and ask one open question that lets them spell out why it matters to them.',
  reflect_sustain_talk:
    'The caller feels stuck or discouraged about changing. Resist arguing for change or giving tips. Validate the friction honestly, affirm their autonomy, and stay curious about what feels heaviest right now.',
};

/** Change talk that is already action: affirm it rather than evoke more. */
const MOBILIZING: ReadonlySet<ChangeTalk> = new Set(['commitment', 'taking_steps']);

/** The note for this turn, or null when it reads neutral, mixed, or crisis risk is active. */
export function buildMiCoachingCue(input: MiCoachingInput): MiCoachingCue | null {
  if (input.crisisActive) return null;
  const utterance = input.utterance.trim();
  if (!utterance) return null;

  const changeTalk = [...new Set(detectChangeTalk(utterance).map((instance) => instance.type))];
  const sustain = detectSustainTalk(utterance).detected;
  if (changeTalk.length > 0 && sustain) return null;

  if (changeTalk.length > 0) {
    const strategy = changeTalk.some((type) => MOBILIZING.has(type))
      ? 'affirm_taking_steps'
      : 'evoke_change_talk';
    return { stance: 'change_talk', strategy, changeTalk, hint: CUE_HINTS[strategy] };
  }
  if (sustain) {
    return {
      stance: 'sustain_talk',
      strategy: 'reflect_sustain_talk',
      changeTalk: [],
      hint: CUE_HINTS.reflect_sustain_talk,
    };
  }
  return null;
}
