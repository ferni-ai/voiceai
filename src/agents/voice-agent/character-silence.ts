/**
 * Silence handling in character mode (promptMode() === 'character'), and in
 * full mode when DE_SCRIPTED_VOICE_CUES is on.
 *
 * @module voice-agent/character-silence
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  getLLMSilenceInstructions,
  type LLMSilenceInstructions,
  type SilenceContext,
} from '../../personas/meaningful-silence.js';
import type { PersonaConfig } from '../../personas/types.js';

/**
 * What Ferni is told when the caller has gone quiet (character mode). Plain,
 * in the character's terms, and it may come to nothing.
 */
const CHARACTER_SILENCE_NOTE =
  "[They've been quiet for a bit. If there's something small and natural to say, the way a friend on the phone would, say it in one short sentence. Don't ask how they feel, don't check they're still there, don't sum up.]";

/**
 * LLM-driven instructions for a natural, contextual silence response.
 *
 * In character mode: a plain note and no canned fallback. The fallback
 * assembled template lines ("How did that feel?", "I noticed you paused
 * there.") and was spoken whenever the model call failed; staying quiet is
 * more human than a scripted line.
 *
 * In full mode with DE_SCRIPTED_VOICE_CUES on: the same note, but only where
 * the template would have spoken (a non-empty fallback), so every block the
 * template applies still holds.
 */
export function silenceResponseInstructions(
  persona: PersonaConfig,
  context: SilenceContext,
  characterSilence: boolean,
  env: Env = process.env
): LLMSilenceInstructions {
  const templateInstructions = getLLMSilenceInstructions(persona, context);
  const useNote =
    characterSilence ||
    (flagOn('DE_SCRIPTED_VOICE_CUES', env) && templateInstructions.fallback !== '');
  return useNote
    ? { ...templateInstructions, instructions: CHARACTER_SILENCE_NOTE, fallback: '' }
    : templateInstructions;
}
