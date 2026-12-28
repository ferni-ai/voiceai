/**
 * Alive Entrances - Making Handoff Transitions Feel Human
 *
 * This system generates entrances that feel like a real person being
 * called over to help, not a robot switching modes.
 *
 * Key principles:
 * 1. CONTEXT BLEEDING - User's emotional state affects entrance energy
 * 2. CAUGHT IN A MOMENT - They were doing something when called
 * 3. RELATIONSHIP MEMORY - Different for 1st vs 10th meeting
 * 4. TIME AWARENESS - Late night vs morning energy
 * 5. SELF-AWARE HUMOR - Acknowledge their own patterns after repeat visits
 * 6. IMPERFECTION - Sometimes trail off, restart, get distracted
 *
 * The goal: Make handoffs feel like a colleague walking over, not a mode switch.
 */

import { getLogger } from '../utils/safe-logger.js';
import { loadBundleById } from './bundles/loader.js';
import type { BundleRuntimeEngine } from './bundles/runtime.js';
import { isEntrancesV2 } from './bundles/types.js';
import {
  applyVoiceAdjustmentToEntrance,
  getVoiceEmotionEntranceAdjustment,
  shouldVoiceOverrideMood,
  type VoiceEmotionEntranceContext,
} from './voice-emotion-entrances.js';

import type {
  AliveEntranceResult,
  EntranceContext,
  PersonaEntranceConfig,
} from './entrances/types.js';
import { HARDCODED_ENTRANCE_CONFIGS } from './entrances/hardcoded-entrance-configs.js';
import {
  getTimeOfDay,
  generateCalmEntrance,
  generateExcitedEntrance,
  generateCaughtMomentEntrance,
  generateSelfAwareEntrance,
  generateRelationshipEntrance,
  generateTimeAppropriateEntrance,
  generateMemoryCallbackEntrance,
  getPersonaGroundedFollowUp,
} from './entrances/entrance-generators.js';

export type { AliveEntranceResult, EntranceContext } from './entrances/types.js';

const log = getLogger();

// ============================================================================
// BUNDLE-LOADED CONFIG CACHE
// ============================================================================

/** Cache for loaded entrance configs from bundles */
const loadedEntranceConfigs = new Map<string, PersonaEntranceConfig | null>();

/**
 * Load entrance configuration from a persona's bundle (v2 schema)
 * Falls back to hardcoded configs if bundle doesn't exist or uses v1
 */
async function loadEntranceConfigFromBundle(
  personaId: string
): Promise<PersonaEntranceConfig | null> {
  // Check cache first
  if (loadedEntranceConfigs.has(personaId)) {
    return loadedEntranceConfigs.get(personaId) || null;
  }

  try {
    const bundle = await loadBundleById(personaId);
    if (!bundle) {
      getLogger().debug({ personaId }, 'No bundle found for persona');
      loadedEntranceConfigs.set(personaId, null);
      return null;
    }

    const behaviors = await bundle.getBehaviors();
    const entrances = behaviors?.entrances;

    // Check if it's v2 schema
    if (!isEntrancesV2(entrances)) {
      getLogger().debug({ personaId }, 'Bundle uses v1 entrances schema, using hardcoded config');
      loadedEntranceConfigs.set(personaId, null);
      return null;
    }

    // Convert v2 schema to PersonaEntranceConfig
    const config: PersonaEntranceConfig = {
      acknowledgments: entrances.acknowledgments || entrances.static_fallback.slice(0, 4),
      selfAwareHumor: entrances.contextual?.self_aware || [],
      calmSupport: entrances.contextual?.user_distressed || [],
      matchedExcitement: entrances.contextual?.user_excited || [],
      quietModes: entrances.contextual?.quiet_hours || [],
      caughtFramings: entrances.contextual?.caught_doing_templates || [],
      memoryCallbacks: entrances.contextual?.memory_callback_templates || [],
    };

    // Validate config has at least some content
    const hasContent =
      config.acknowledgments.length > 0 ||
      config.calmSupport.length > 0 ||
      config.matchedExcitement.length > 0;

    if (!hasContent) {
      getLogger().warn({ personaId }, 'v2 entrances schema has no usable content');
      loadedEntranceConfigs.set(personaId, null);
      return null;
    }

    getLogger().info(
      {
        personaId,
        acknowledgments: config.acknowledgments.length,
        selfAware: config.selfAwareHumor.length,
        calm: config.calmSupport.length,
        excited: config.matchedExcitement.length,
      },
      '✅ Loaded v2 entrances config from bundle'
    );

    loadedEntranceConfigs.set(personaId, config);
    return config;
  } catch (err) {
    getLogger().debug({ error: String(err), personaId }, 'Failed to load entrances from bundle');
    loadedEntranceConfigs.set(personaId, null);
    return null;
  }
}

/**
 * Get entrance config: tries bundle first, falls back to hardcoded
 */
async function getEntranceConfig(personaId: string): Promise<PersonaEntranceConfig | null> {
  // Try loading from bundle first
  const bundleConfig = await loadEntranceConfigFromBundle(personaId);
  if (bundleConfig) {
    return bundleConfig;
  }

  // Fall back to hardcoded configs
  return HARDCODED_ENTRANCE_CONFIGS[personaId] || null;
}

/** Clear the entrance config cache (useful for hot reload) */
export function clearEntranceConfigCache(): void {
  loadedEntranceConfigs.clear();
  getLogger().debug('Entrance config cache cleared');
}

// ============================================================================
// MAIN GENERATOR
// ============================================================================

/**
 * Generate an "alive" entrance that adapts to context
 * Uses runtime quirks data and conversation context
 */
export async function generateAliveEntrance(
  runtime: BundleRuntimeEngine | null,
  personaId: string,
  options: {
    userMood?: EntranceContext['userMood'];
    precedingTopic?: string;
    meetingCount?: number;
    lastTopicWithAgent?: string;
    relationshipStage?: EntranceContext['relationshipStage'];
    referringAgent?: string;
    userName?: string;
    /** Session ID for variety tracking - prevents repetitive quirks */
    sessionId?: string;
    /** Voice emotion context for better-than-human entrance adaptation */
    voiceEmotion?: VoiceEmotionEntranceContext;
  } = {}
): Promise<AliveEntranceResult | null> {
  // Load config from bundle (v2) or fall back to hardcoded
  const config = await getEntranceConfig(personaId);
  if (!config) {
    getLogger().debug({ personaId }, 'No entrance config for persona (tried bundle and hardcoded)');
    return null;
  }

  // =========================================================================
  // VOICE EMOTION OVERRIDE
  // When voice tells a different story than text, trust the voice
  // =========================================================================
  let effectiveMood = options.userMood || 'unknown';

  if (options.voiceEmotion) {
    const voiceAdjustment = getVoiceEmotionEntranceAdjustment(options.voiceEmotion);

    // Check if voice should override text-based mood
    if (shouldVoiceOverrideMood(effectiveMood, options.voiceEmotion)) {
      if (voiceAdjustment.overrideMood) {
        getLogger().debug(
          {
            personaId,
            textMood: effectiveMood,
            voiceMood: voiceAdjustment.overrideMood,
            reason: voiceAdjustment.reason,
          },
          '🎙️ Voice emotion overriding text mood for entrance'
        );
        effectiveMood = voiceAdjustment.overrideMood;
      }
    }
  }

  // Build context
  const ctx: EntranceContext = {
    personaId,
    personaName: personaId, // Will be overridden if available
    userMood: effectiveMood,
    precedingTopic: options.precedingTopic,
    meetingCount: options.meetingCount || 1,
    lastTopicWithAgent: options.lastTopicWithAgent,
    relationshipStage: options.relationshipStage,
    timeOfDay: getTimeOfDay(),
    referringAgent: options.referringAgent,
    userName: options.userName,
  };

  // Priority 1: If user is stressed, ALWAYS come in calm
  if (ctx.userMood === 'stressed' || ctx.userMood === 'sad') {
    getLogger().debug(
      { personaId, userMood: ctx.userMood },
      'Using calm entrance for stressed user'
    );
    return generateCalmEntrance(config, ctx);
  }

  // Priority 2: If user is excited, match their energy
  if (ctx.userMood === 'excited' && Math.random() < 0.7) {
    getLogger().debug({ personaId }, 'Matching user excitement');
    return generateExcitedEntrance(config, ctx);
  }

  // Priority 3: Late night / early morning - softer energy (40% chance)
  if (
    (ctx.timeOfDay === 'late_night' || ctx.timeOfDay === 'early_morning') &&
    Math.random() < 0.4
  ) {
    getLogger().debug({ personaId, timeOfDay: ctx.timeOfDay }, 'Using time-appropriate entrance');
    return generateTimeAppropriateEntrance(config, ctx);
  }

  // Priority 4: Memory callback for returning visitors (50% chance - Better Than Human!)
  // Memory is our superpower - we remember what human friends forget
  if (ctx.lastTopicWithAgent && Math.random() < 0.5) {
    const memoryEntrance = generateMemoryCallbackEntrance(config, ctx);
    if (memoryEntrance) {
      getLogger().info(
        { personaId, topic: ctx.lastTopicWithAgent, style: 'memory_callback' },
        '🧠 BETTER THAN HUMAN: Memory callback entrance - referencing past conversation'
      );
      return memoryEntrance;
    }
  }

  // Priority 5: Self-aware humor for repeat visitors (25% chance after 3+ meetings)
  if (ctx.meetingCount >= 3 && Math.random() < 0.25) {
    getLogger().debug({ personaId, meetingCount: ctx.meetingCount }, 'Using self-aware entrance');
    return generateSelfAwareEntrance(config, ctx);
  }

  // Priority 6: Relationship-based greeting (40% chance if relationship > stranger)
  if (ctx.relationshipStage && ctx.relationshipStage !== 'stranger' && Math.random() < 0.4) {
    const relationshipEntrance = generateRelationshipEntrance(config, ctx);
    if (relationshipEntrance) {
      getLogger().info(
        { personaId, relationshipStage: ctx.relationshipStage, style: 'relationship_based' },
        '💝 ENTRANCE: Relationship-aware greeting based on connection depth'
      );
      return relationshipEntrance;
    }
  }

  // Priority 7: "Caught doing" moment using quirks (35% chance if runtime available)
  // Pass sessionId for variety tracking - prevents repetitive quirks
  if (runtime && Math.random() < 0.35) {
    try {
      await runtime.loadInnerWorld();
      const caughtDoing = runtime.getCaughtDoing(options.sessionId);
      if (caughtDoing) {
        getLogger().debug({ personaId, caughtDoing }, 'Using caught-moment entrance');
        return generateCaughtMomentEntrance(config, ctx, caughtDoing);
      }
    } catch (err) {
      getLogger().debug({ error: String(err) }, 'Could not get caught_doing from runtime');
    }
  }

  // Fallback: Random acknowledgment (still better than fully static)
  const acknowledgment =
    config.acknowledgments[Math.floor(Math.random() * config.acknowledgments.length)];

  // Add a persona-grounded follow-up question using cognitive profiles
  const followUp = getPersonaGroundedFollowUp(personaId);

  let result: AliveEntranceResult = {
    entrance: `${acknowledgment}${followUp}`,
    style: 'static_fallback',
  };

  // Apply voice emotion adjustment to final entrance
  if (options.voiceEmotion) {
    const voiceAdjustment = getVoiceEmotionEntranceAdjustment(options.voiceEmotion);
    result = applyVoiceAdjustmentToEntrance(result, voiceAdjustment);
  }

  getLogger().info(
    {
      personaId,
      style: result.style,
      userMood: ctx.userMood,
      meetingCount: ctx.meetingCount,
      hasMemory: !!ctx.lastTopicWithAgent,
    },
    '🎭 ENTRANCE: Generated alive entrance'
  );

  return result;
}

/**
 * Simple function to get an alive entrance with minimal context
 * Use this when you don't have full conversation context
 */
export async function getAliveEntrance(
  personaId: string,
  runtime?: BundleRuntimeEngine | null,
  userMood?: EntranceContext['userMood']
): Promise<string> {
  const result = await generateAliveEntrance(runtime || null, personaId, { userMood });

  if (result) {
    getLogger().info(
      { personaId, style: result.style, components: result.components },
      '✨ Generated alive entrance'
    );
    return result.entrance;
  }

  // Ultimate fallback
  return `Hello, I'm ${personaId}. What's going on?`;
}

// ============================================================================
// HANDOFF INTEGRATION
// ============================================================================

/**
 * Get an alive entrance for a handoff event
 * This is the main entry point for the handoff system
 *
 * @param personaId - The persona being handed off to
 * @param options - Context about the handoff
 * @returns Entrance string or null if should fall back to static
 */
export async function getAliveEntranceForHandoff(
  personaId: string,
  options: {
    // User state from conversation
    userMood?: EntranceContext['userMood'];
    precedingTopic?: string;

    // Relationship with this persona
    meetingCount?: number;
    lastTopicWithAgent?: string;
    relationshipStage?: EntranceContext['relationshipStage'];

    // Handoff context
    referringAgent?: string;
    userName?: string;

    // Runtime for quirks data
    runtime?: BundleRuntimeEngine | null;

    // Voice emotion for better-than-human entrance adaptation
    voiceEmotion?: VoiceEmotionEntranceContext;
  } = {}
): Promise<string | null> {
  try {
    const result = await generateAliveEntrance(options.runtime || null, personaId, {
      userMood: options.userMood,
      precedingTopic: options.precedingTopic,
      meetingCount: options.meetingCount || 1,
      lastTopicWithAgent: options.lastTopicWithAgent,
      relationshipStage: options.relationshipStage,
      referringAgent: options.referringAgent,
      userName: options.userName,
      voiceEmotion: options.voiceEmotion,
    });

    if (result) {
      getLogger().info(
        {
          personaId,
          style: result.style,
          userMood: options.userMood,
          meetingCount: options.meetingCount,
        },
        '✨ Generated alive entrance for handoff'
      );
      return result.entrance;
    }

    return null;
  } catch (err) {
    getLogger().debug({ error: String(err), personaId }, 'Alive entrance generation failed');
    return null;
  }
}

/**
 * Detect user mood from recent conversation context
 * This is a simplified version - could be enhanced with emotion detection
 */
export function detectUserMoodFromContext(
  lastUserMessage?: string,
  lastEmotionAnalysis?: { primary: string; intensity: number; distressLevel?: number }
): EntranceContext['userMood'] {
  // If we have emotion analysis, use it
  if (lastEmotionAnalysis) {
    if (lastEmotionAnalysis.distressLevel && lastEmotionAnalysis.distressLevel > 0.6) {
      return 'stressed';
    }
    const primary = lastEmotionAnalysis.primary.toLowerCase();
    if (['sadness', 'fear', 'anxiety'].includes(primary)) return 'sad';
    if (['anger', 'frustration'].includes(primary)) return 'stressed';
    if (['joy', 'excitement', 'happiness'].includes(primary)) return 'excited';
    if (['confusion', 'uncertainty'].includes(primary)) return 'confused';
  }

  // Simple keyword detection as fallback
  if (lastUserMessage) {
    const lower = lastUserMessage.toLowerCase();
    if (lower.includes('stressed') || lower.includes('overwhelmed') || lower.includes('anxious')) {
      return 'stressed';
    }
    if (lower.includes('excited') || lower.includes('amazing') || lower.includes("can't wait")) {
      return 'excited';
    }
    if (lower.includes('sad') || lower.includes('upset') || lower.includes('depressed')) {
      return 'sad';
    }
    if (
      lower.includes('confused') ||
      lower.includes("don't understand") ||
      lower.includes('not sure')
    ) {
      return 'confused';
    }
  }

  return 'neutral';
}

// ============================================================================
// EXPORTS
// ============================================================================

export { getTimeOfDay, HARDCODED_ENTRANCE_CONFIGS };
