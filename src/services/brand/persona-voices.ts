/**
 * Persona Voice Profiles
 *
 * Distinct voice configurations for each Ferni persona.
 * These profiles ensure each specialist sounds unique while
 * staying on-brand.
 *
 * @module @ferni/brand/persona-voices
 */

import type { ContextType, PersonaId, PersonaVoice } from './types.js';
import { CORE_VOICES_A } from './voices/core-voices-a.js';
import { CORE_VOICES_B } from './voices/core-voices-b.js';
import { CORE_VOICES_C } from './voices/core-voices-c.js';
import { MARKETPLACE_VOICES_A } from './voices/marketplace-voices-a.js';
import { MARKETPLACE_VOICES_B } from './voices/marketplace-voices-b.js';

/**
 * Complete voice profiles for all personas
 */
export const PERSONA_VOICES: Record<PersonaId, PersonaVoice> = {
  ...CORE_VOICES_A,
  ...CORE_VOICES_B,
  ...CORE_VOICES_C,
  ...MARKETPLACE_VOICES_A,
  ...MARKETPLACE_VOICES_B,
};

/**
 * Get a persona voice profile by ID
 */
export function getPersonaVoice(personaId: PersonaId): PersonaVoice {
  return PERSONA_VOICES[personaId] ?? PERSONA_VOICES.ferni;
}

/**
 * Get all core team personas (not marketplace)
 */
export function getCorePersonas(): PersonaVoice[] {
  return ['ferni', 'jack', 'peter', 'alex', 'maya', 'jordan', 'nayan'].map(
    (id) => PERSONA_VOICES[id as PersonaId]
  );
}

/**
 * Get marketplace personas
 */
export function getMarketplacePersonas(): PersonaVoice[] {
  return ['eli', 'marcus', 'kenji', 'carmen', 'amara', 'sasha', 'ray'].map(
    (id) => PERSONA_VOICES[id as PersonaId]
  );
}

/**
 * Get a random greeting for a persona
 */
export function getRandomGreeting(personaId: PersonaId): string {
  const persona = getPersonaVoice(personaId);
  const { greetings } = persona;
  return greetings[Math.floor(Math.random() * greetings.length)];
}

/**
 * Get response patterns for a context
 */
export function getResponsePatterns(personaId: PersonaId, context: ContextType): string[] {
  const persona = getPersonaVoice(personaId);
  return persona.responsePatterns[context] ?? persona.responsePatterns.checkin;
}

/**
 * Check if content matches persona anti-patterns
 */
export function containsAntiPattern(content: string, personaId: PersonaId): string | null {
  const persona = getPersonaVoice(personaId);
  const lowerContent = content.toLowerCase();

  for (const pattern of persona.antiPatterns) {
    if (lowerContent.includes(pattern.toLowerCase())) {
      return pattern;
    }
  }

  return null;
}
