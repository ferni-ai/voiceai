/**
 * Alive Entrances - Making Handoff Transitions Feel Human
 *
 * Orchestrates bundle v2 config loading, voice-emotion mood overrides, and
 * priority selection across modular entrance generators so handoffs feel like
 * a colleague stepping in rather than a mode switch.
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
import {
  HARDCODED_ENTRANCE_CONFIGS,
  type PersonaEntranceConfig,
} from './entrances/hardcoded-entrance-configs.js';
import {
  detectUserMoodFromContext,
  generateCalmEntrance,
  generateCaughtMomentEntrance,
  generateExcitedEntrance,
  generateMemoryCallbackEntrance,
  generateRelationshipEntrance,
  generateSelfAwareEntrance,
  generateTimeAppropriateEntrance,
  getPersonaGroundedFollowUp,
  getTimeOfDay,
  type AliveEntranceResult,
  type EntranceContext,
} from './entrances/entrance-generators.js';

export type { AliveEntranceResult, EntranceContext };
export { detectUserMoodFromContext, getTimeOfDay, HARDCODED_ENTRANCE_CONFIGS };

// ============================================================================
// BUNDLE-LOADED CONFIG CACHE
// ============================================================================

const loadedEntranceConfigs = new Map<string, PersonaEntranceConfig | null>();

function listOrEmpty(items?: string[]): string[] {
  return items ?? [];
}

function mapV2EntrancesToConfig(entrances: {
  acknowledgments?: string[];
  static_fallback: string[];
  contextual?: {
    self_aware?: string[];
    user_distressed?: string[];
    user_excited?: string[];
    quiet_hours?: string[];
    caught_doing_templates?: string[];
    memory_callback_templates?: string[];
  };
}): PersonaEntranceConfig | null {
  const ctx = entrances.contextual;
  const config: PersonaEntranceConfig = {
    acknowledgments: entrances.acknowledgments ?? entrances.static_fallback.slice(0, 4),
    selfAwareHumor: listOrEmpty(ctx?.self_aware),
    calmSupport: listOrEmpty(ctx?.user_distressed),
    matchedExcitement: listOrEmpty(ctx?.user_excited),
    quietModes: listOrEmpty(ctx?.quiet_hours),
    caughtFramings: listOrEmpty(ctx?.caught_doing_templates),
    memoryCallbacks: listOrEmpty(ctx?.memory_callback_templates),
  };
  const total =
    config.acknowledgments.length + config.calmSupport.length + config.matchedExcitement.length;
  return total > 0 ? config : null;
}

async function loadEntranceConfigFromBundle(
  personaId: string
): Promise<PersonaEntranceConfig | null> {
  if (loadedEntranceConfigs.has(personaId)) {
    return loadedEntranceConfigs.get(personaId) ?? null;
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
    if (!isEntrancesV2(entrances)) {
      getLogger().debug({ personaId }, 'Bundle uses v1 entrances schema, using hardcoded config');
      loadedEntranceConfigs.set(personaId, null);
      return null;
    }

    const config = mapV2EntrancesToConfig(entrances);
    if (!config) {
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

async function getEntranceConfig(personaId: string): Promise<PersonaEntranceConfig | null> {
  const bundleConfig = await loadEntranceConfigFromBundle(personaId);
  return bundleConfig ?? HARDCODED_ENTRANCE_CONFIGS[personaId] ?? null;
}

/** Clear the entrance config cache (useful for hot reload) */
export function clearEntranceConfigCache(): void {
  loadedEntranceConfigs.clear();
  getLogger().debug('Entrance config cache cleared');
}

// ============================================================================
// MAIN GENERATOR
// ============================================================================

interface AliveEntranceOptions {
  userMood?: EntranceContext['userMood'];
  precedingTopic?: string;
  meetingCount?: number;
  lastTopicWithAgent?: string;
  relationshipStage?: EntranceContext['relationshipStage'];
  referringAgent?: string;
  userName?: string;
  sessionId?: string;
  voiceEmotion?: VoiceEmotionEntranceContext;
}

function resolveEffectiveMood(
  personaId: string,
  textMood: EntranceContext['userMood'],
  voiceEmotion?: VoiceEmotionEntranceContext
): EntranceContext['userMood'] {
  if (!voiceEmotion) return textMood;
  const voiceAdjustment = getVoiceEmotionEntranceAdjustment(voiceEmotion);
  if (shouldVoiceOverrideMood(textMood, voiceEmotion) && voiceAdjustment.overrideMood) {
    getLogger().debug(
      {
        personaId,
        textMood,
        voiceMood: voiceAdjustment.overrideMood,
        reason: voiceAdjustment.reason,
      },
      '🎙️ Voice emotion overriding text mood for entrance'
    );
    return voiceAdjustment.overrideMood;
  }
  return textMood;
}

function selectMoodOrTimeEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult | null {
  const { personaId } = ctx;
  if (ctx.userMood === 'stressed' || ctx.userMood === 'sad') {
    getLogger().debug(
      { personaId, userMood: ctx.userMood },
      'Using calm entrance for stressed user'
    );
    return generateCalmEntrance(config);
  }
  if (ctx.userMood === 'excited' && Math.random() < 0.7) {
    getLogger().debug({ personaId }, 'Matching user excitement');
    return generateExcitedEntrance(config);
  }
  if (
    (ctx.timeOfDay === 'late_night' || ctx.timeOfDay === 'early_morning') &&
    Math.random() < 0.4
  ) {
    getLogger().debug({ personaId, timeOfDay: ctx.timeOfDay }, 'Using time-appropriate entrance');
    return generateTimeAppropriateEntrance(config, ctx);
  }
  return null;
}

function selectRelationshipOrMemoryEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult | null {
  const { personaId } = ctx;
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
  if (ctx.meetingCount >= 3 && Math.random() < 0.25) {
    getLogger().debug({ personaId, meetingCount: ctx.meetingCount }, 'Using self-aware entrance');
    return generateSelfAwareEntrance(config, ctx);
  }
  if (ctx.relationshipStage && ctx.relationshipStage !== 'stranger' && Math.random() < 0.4) {
    const relationshipEntrance = generateRelationshipEntrance(ctx);
    if (relationshipEntrance) {
      getLogger().info(
        { personaId, relationshipStage: ctx.relationshipStage, style: 'relationship_based' },
        '💝 ENTRANCE: Relationship-aware greeting based on connection depth'
      );
      return relationshipEntrance;
    }
  }
  return null;
}

function selectSyncContextualEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult | null {
  return selectMoodOrTimeEntrance(config, ctx) ?? selectRelationshipOrMemoryEntrance(config, ctx);
}

/**
 * Generate an "alive" entrance that adapts to context.
 */
export async function generateAliveEntrance(
  runtime: BundleRuntimeEngine | null,
  personaId: string,
  options: AliveEntranceOptions = {}
): Promise<AliveEntranceResult | null> {
  const config = await getEntranceConfig(personaId);
  if (!config) {
    getLogger().debug({ personaId }, 'No entrance config for persona (tried bundle and hardcoded)');
    return null;
  }

  const effectiveMood = resolveEffectiveMood(
    personaId,
    options.userMood || 'unknown',
    options.voiceEmotion
  );

  const ctx: EntranceContext = {
    personaId,
    personaName: personaId,
    userMood: effectiveMood,
    precedingTopic: options.precedingTopic,
    meetingCount: options.meetingCount ?? 1,
    lastTopicWithAgent: options.lastTopicWithAgent,
    relationshipStage: options.relationshipStage,
    timeOfDay: getTimeOfDay(),
    referringAgent: options.referringAgent,
    userName: options.userName,
  };

  const contextual = selectSyncContextualEntrance(config, ctx);
  if (contextual) return contextual;

  if (runtime && Math.random() < 0.35) {
    try {
      await runtime.loadInnerWorld();
      const caughtDoing = runtime.getCaughtDoing(options.sessionId);
      if (caughtDoing) {
        getLogger().debug({ personaId, caughtDoing }, 'Using caught-moment entrance');
        return generateCaughtMomentEntrance(config, caughtDoing);
      }
    } catch (err) {
      getLogger().debug({ error: String(err) }, 'Could not get caught_doing from runtime');
    }
  }

  const acknowledgment =
    config.acknowledgments[Math.floor(Math.random() * config.acknowledgments.length)];
  const followUp = getPersonaGroundedFollowUp(personaId);

  let result: AliveEntranceResult = {
    entrance: `${acknowledgment}${followUp}`,
    style: 'static_fallback',
  };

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
 * Simple function to get an alive entrance with minimal context.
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

  return `Hello, I'm ${personaId}. What's going on?`;
}

/**
 * Get an alive entrance for a handoff event.
 */
export async function getAliveEntranceForHandoff(
  personaId: string,
  options: AliveEntranceOptions & { runtime?: BundleRuntimeEngine | null } = {}
): Promise<string | null> {
  try {
    const result = await generateAliveEntrance(options.runtime || null, personaId, {
      userMood: options.userMood,
      precedingTopic: options.precedingTopic,
      meetingCount: options.meetingCount ?? 1,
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
