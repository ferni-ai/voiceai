/**
 * Cognitive Profiles for Each Persona
 *
 * > "We believe in making AI human, and the decisions we make will reflect that."
 *
 * Defines HOW each persona THINKS - their reasoning style,
 * attention patterns, cognitive biases, and metacognitive awareness.
 *
 * These profiles make each AI truly different, not just in personality
 * but in how they approach problems and process information.
 *
 * Real humans have blind spots, biases, and uncertainty. So do we.
 */

import type { CognitiveProfile, AttentionFocus } from './cognitive-types.js';
import { getLogger } from '../utils/safe-logger.js';

const log = getLogger();

import { alexCognitiveProfile } from './cognitive-profiles/alex-profile.js';
import { ferniCognitiveProfile } from './cognitive-profiles/ferni-profile.js';
import { jordanCognitiveProfile } from './cognitive-profiles/jordan-profile.js';
import { mayaCognitiveProfile } from './cognitive-profiles/maya-profile.js';
import { nayanCognitiveProfile } from './cognitive-profiles/nayan-profile.js';
import { peterCognitiveProfile } from './cognitive-profiles/peter-profile.js';

export {
  alexCognitiveProfile,
  ferniCognitiveProfile,
  jordanCognitiveProfile,
  mayaCognitiveProfile,
  nayanCognitiveProfile,
  peterCognitiveProfile,
};

// ============================================================================
// EXPORT MAP (Hardcoded fallbacks)
// ============================================================================

/**
 * Hardcoded cognitive profiles - used as fallbacks when bundles aren't loaded.
 * NOTE: Prefer loading from bundles via loadCognitiveProfileFromBundle()
 */
export const cognitiveProfiles: Record<string, CognitiveProfile> = {
  ferni: ferniCognitiveProfile,
  'peter-john': peterCognitiveProfile,
  'alex-chen': alexCognitiveProfile,
  'maya-santos': mayaCognitiveProfile,
  'jordan-taylor': jordanCognitiveProfile,
  'nayan-patel': nayanCognitiveProfile,
};

// ============================================================================
// BUNDLE-LOADED COGNITIVE PROFILES
// ============================================================================

/**
 * Cache for cognitive profiles loaded from bundles.
 * Populated when bundles are loaded at startup.
 */
const bundleCognitiveProfiles = new Map<string, CognitiveProfile>();

/**
 * Register a cognitive profile loaded from a bundle.
 * Called by the bundle adapter when loading persona bundles.
 */
export function registerBundleCognitiveProfile(personaId: string, profile: CognitiveProfile): void {
  bundleCognitiveProfiles.set(personaId, profile);
}

/**
 * Clear bundle cognitive profiles (for testing).
 */
export function clearBundleCognitiveProfiles(): void {
  bundleCognitiveProfiles.clear();
}

/**
 * Convert bundle cognitive JSON to CognitiveProfile type.
 * Handles the snake_case to camelCase conversion.
 */
export function convertBundleCognitive(bundleCognitive: Record<string, unknown>): CognitiveProfile {
  // Convert attention profile
  const attention = bundleCognitive.attention as Record<string, unknown> | undefined;
  const theoryOfMind = bundleCognitive.theory_of_mind as Record<string, unknown> | undefined;
  const biases = bundleCognitive.biases as Record<string, unknown> | undefined;
  const metacognition = bundleCognitive.metacognition as Record<string, unknown> | undefined;
  const informationProcessing = bundleCognitive.information_processing as
    Record<string, unknown> | undefined;

  return {
    reasoningStyle: bundleCognitive.reasoning_style as CognitiveProfile['reasoningStyle'],
    secondaryReasoning:
      bundleCognitive.secondary_reasoning as CognitiveProfile['secondaryReasoning'],
    uncertaintyResponse:
      bundleCognitive.uncertainty_response as CognitiveProfile['uncertaintyResponse'],

    attention: attention
      ? {
          primaryFocus: attention.primary_focus as AttentionFocus[],
          blindSpots: attention.blind_spots as AttentionFocus[],
          curiosityTriggers: attention.curiosity_triggers as string[],
          attentionMagnets: attention.attention_magnets as string[],
          focusPersistence: attention.focus_persistence as number,
        }
      : cognitiveProfiles.ferni.attention, // Fallback

    theoryOfMind: theoryOfMind
      ? {
          adaptiveness: theoryOfMind.adaptiveness as number,
          defaultExpertiseAssumption: theoryOfMind.default_expertise as
            'novice' | 'intermediate' | 'expert',
          comprehensionChecks: theoryOfMind.comprehension_checks as string[],
          expertiseRecognition: theoryOfMind.expertise_recognition as string[],
          simplificationPhrases: theoryOfMind.simplification_phrases as string[],
          misunderstandingRecovery: theoryOfMind.misunderstanding_recovery as string[],
        }
      : cognitiveProfiles.ferni.theoryOfMind, // Fallback

    biases: biases
      ? {
          primaryBiases: (biases.primary_biases as Array<Record<string, unknown>>).map((b) => ({
            type: b.type as string,
            manifestation: b.manifestation as string,
            triggers: b.triggers as string[],
          })) as CognitiveProfile['biases']['primaryBiases'],
          biasIntensity: biases.bias_intensity as number,
          selfAwareness: biases.self_awareness as boolean,
          biasRecognitionPhrases: biases.bias_recognition_phrases as string[],
        }
      : cognitiveProfiles.ferni.biases, // Fallback

    metacognition: metacognition
      ? {
          reflectionFrequency: metacognition.reflection_frequency as number,
          knownStrengths: metacognition.known_strengths as string[],
          knownLimitations: metacognition.known_limitations as string[],
          uncertaintyExpressions: (
            metacognition.uncertainty_expressions as Array<Record<string, unknown>>
          ).map((u) => ({
            confidenceRange: u.confidence_range as [number, number],
            phrases: u.phrases as string[],
          })),
          confidenceSignaling:
            (metacognition.confidence_signaling as Array<Record<string, unknown>> | undefined)?.map(
              (c) => ({
                name: c.name as
                  'very_confident' | 'confident' | 'uncertain' | 'speculating' | 'guessing',
                markers: c.markers as string[],
              })
            ) || cognitiveProfiles.ferni.metacognition.confidenceSignaling,
          mindChangeExpressions: metacognition.mind_change_expressions as string[],
        }
      : cognitiveProfiles.ferni.metacognition, // Fallback

    informationProcessing: informationProcessing
      ? {
          deliberationLevel: informationProcessing.deliberation_level as number,
          contextRequirement: informationProcessing.context_requirement as number,
          preferredFormat: informationProcessing.preferred_format as
            'stories' | 'data' | 'examples' | 'principles',
          conflictResolution: informationProcessing.conflict_resolution as
            'integrate' | 'prioritize' | 'acknowledge',
          thinkingAloudPhrases: informationProcessing.thinking_aloud_phrases as string[],
        }
      : cognitiveProfiles.ferni.informationProcessing, // Fallback

    signatureThinkingPhrases: (bundleCognitive.signature_thinking_phrases as string[]) || [],
  };
}

// ============================================================================
// PROFILE RETRIEVAL
// ============================================================================

/**
 * Get cognitive profile for a persona.
 * Checks bundle-loaded profiles first, falls back to hardcoded profiles.
 *
 * @param personaId - Canonical persona ID
 * @returns CognitiveProfile or undefined if not found
 */
export function getCognitiveProfile(personaId: string): CognitiveProfile | undefined {
  // Check bundle-loaded profiles first (preferred)
  const bundleProfile = bundleCognitiveProfiles.get(personaId);
  if (bundleProfile) {
    return bundleProfile;
  }

  // Fall back to hardcoded profiles
  const hardcoded = cognitiveProfiles[personaId];
  if (hardcoded) {
    log.debug({ personaId }, 'Using hardcoded cognitive profile (bundle not loaded)');
  }
  return hardcoded;
}

/**
 * Check if a cognitive profile exists (in either bundles or hardcoded).
 */
export function hasCognitiveProfile(personaId: string): boolean {
  return bundleCognitiveProfiles.has(personaId) || personaId in cognitiveProfiles;
}

export default cognitiveProfiles;
