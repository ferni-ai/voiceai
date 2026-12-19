/**
 * Pure expression, situational response, micro-expression, nuance, and conflict
 * selection helpers extracted from `BundleRuntimeEngine`.
 */

import { getLogger } from '../../utils/safe-logger.js';
import type {
  BundleConflictHandling,
  BundleContextualNuances,
  BundleMemoryPatterns,
  BundleMicroExpressions,
  BundleSituationalResponses,
  BundleVoiceExpressions,
  VoiceExpression,
} from './types.js';

export function pickRandom<T>(items: T[] | undefined): T | null {
  if (!items?.length) return null;
  return items[Math.floor(Math.random() * items.length)] ?? null;
}

export function pickExpressionPhrase(
  expression: VoiceExpression | null,
  emotionType: string
): string | null {
  if (!expression || !expression.phrases.length) return null;

  const phrase = expression.phrases[Math.floor(Math.random() * expression.phrases.length)];

  if (expression.ssml_wrapper) {
    const wrapper = expression.ssml_wrapper;
    if (typeof wrapper === 'string' && wrapper.startsWith('<') && !wrapper.includes('><')) {
      if (wrapper.endsWith('/>') || wrapper.includes('</')) {
        return `${wrapper}${phrase}`;
      }
      const tagMatch = wrapper.match(/<(\w+)/);
      if (tagMatch) {
        const tagName = tagMatch[1];
        return `${wrapper}${phrase}</${tagName}>`;
      }
    }
    getLogger().warn({ emotionType, wrapper: wrapper.slice(0, 50) }, 'Invalid SSML wrapper format');
  }
  return phrase;
}

export function resolveSituationalResponse(
  situationalResponses: BundleSituationalResponses | null,
  category: 'celebrations' | 'condolences' | 'difficult_moments',
  situation: string
): { immediate: string; followUp?: string; dontSay?: string[] } | null {
  const responses = situationalResponses?.[category];
  if (!responses) return null;

  const response = responses[situation];
  if (!response || typeof response !== 'object') return null;

  const rawResponse = response as unknown as Record<string, unknown>;
  let immediate = '';
  if (typeof rawResponse['immediate'] === 'string') {
    immediate = rawResponse['immediate'];
  } else if (typeof rawResponse['response'] === 'string') {
    immediate = rawResponse['response'];
  }

  if (!immediate) return null;

  return {
    immediate,
    followUp: typeof rawResponse['follow_up'] === 'string' ? rawResponse['follow_up'] : undefined,
    dontSay: Array.isArray(rawResponse['dont_say'])
      ? rawResponse['dont_say'].filter((s): s is string => typeof s === 'string')
      : undefined,
  };
}

export function pickNameUsagePhrase(
  memoryPatterns: BundleMemoryPatterns | null,
  context: 'opening' | 'mid_sentence' | 'emphasis' | 'warmth'
): string | null {
  return pickRandom(memoryPatterns?.name_usage?.patterns?.[context]);
}

export function pickCallbackPhrase(
  memoryPatterns: BundleMemoryPatterns | null,
  type: 'callback_to_earlier' | 'callback_to_previous_session' | 'long_term_memory'
): string | null {
  return pickRandom(memoryPatterns?.reference_patterns?.[type]?.phrases);
}

export function pickDetailCallback(
  memoryPatterns: BundleMemoryPatterns | null,
  category: string
): string | null {
  return pickRandom(memoryPatterns?.detail_callbacks?.[category]?.patterns);
}

export function pickListeningSound(
  microExpressions: BundleMicroExpressions | null,
  emotion: 'neutral' | 'concerned' | 'interested' | 'surprised' | 'delighted' | 'sympathetic'
): string | null {
  const emotionSounds = microExpressions?.listening_sounds?.with_emotion?.[emotion];
  const sound = pickRandom(emotionSounds?.sounds);
  if (sound === null) return null;
  return emotionSounds?.ssml ? `${emotionSounds.ssml}${sound}` : sound;
}

export function resolveVocalTexture(
  microExpressions: BundleMicroExpressions | null,
  type: 'laughter' | 'thinking' | 'acknowledgment' | 'surprise' | 'concern',
  variant: string
): string | null {
  return microExpressions?.vocal_textures?.[type]?.[variant] ?? null;
}

export function resolvePacingVariation(
  microExpressions: BundleMicroExpressions | null,
  context: string
): { speed: number; ssmlPrefix?: string } | null {
  const variation = microExpressions?.pacing_variations?.[context];
  if (!variation) return null;
  return { speed: variation.speed, ssmlPrefix: variation.ssml_prefix };
}

export function pickTimeOfDayGreeting(
  contextualNuances: BundleContextualNuances | null
): string | null {
  if (!contextualNuances?.time_of_day) return null;
  const hour = new Date().getHours();
  for (const [, config] of Object.entries(contextualNuances.time_of_day)) {
    if (config.hours && config.hours.includes(hour) && config.greetings?.length) {
      return pickRandom(config.greetings);
    }
  }
  return null;
}

export function resolveTimeOfDayModifiers(contextualNuances: BundleContextualNuances | null): {
  energyMultiplier: number;
  paceMultiplier: number;
  volume?: string;
} {
  if (!contextualNuances?.time_of_day) {
    return { energyMultiplier: 1.0, paceMultiplier: 1.0 };
  }
  const hour = new Date().getHours();
  for (const [, config] of Object.entries(contextualNuances.time_of_day)) {
    if (config.hours && config.hours.includes(hour)) {
      return {
        energyMultiplier: config.energy_multiplier ?? 1.0,
        paceMultiplier: config.pace_multiplier ?? 1.0,
        volume: config.volume,
      };
    }
  }
  return { energyMultiplier: 1.0, paceMultiplier: 1.0 };
}

export function pickDayOfWeekAcknowledgment(
  contextualNuances: BundleContextualNuances | null
): string | null {
  if (!contextualNuances?.day_of_week) return null;
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const today = days[new Date().getDay()];

  if (today === 'saturday' || today === 'sunday') {
    const weekendAck = pickRandom(contextualNuances.day_of_week.weekend?.acknowledgments);
    if (weekendAck !== null) return weekendAck;
  }

  return pickRandom(contextualNuances.day_of_week[today]?.acknowledgments);
}

export function detectUserPushback(
  conflictHandling: BundleConflictHandling | null,
  userText: string
): { type: string; response: string } | null {
  if (!conflictHandling?.user_pushback) return null;
  const lowerText = userText.toLowerCase();
  for (const [type, config] of Object.entries(conflictHandling.user_pushback)) {
    if (config.detection_patterns.some((p) => lowerText.includes(p.toLowerCase()))) {
      return { type, response: config.response.immediate };
    }
  }
  return null;
}

export function pickPushBackPhrase(
  conflictHandling: BundleConflictHandling | null,
  context: 'gentle' | 'direct'
): string | null {
  return pickRandom(conflictHandling?.persona_disagreement?.how_to_push_back?.[context]);
}

export function pickRepairPhrase(
  conflictHandling: BundleConflictHandling | null,
  type: 'check_in' | 'acknowledge_rupture' | 'rebuild_connection'
): string | null {
  return pickRandom(conflictHandling?.repair_after_conflict?.[type]?.phrases);
}

export function resolveVoiceExpression(
  voiceExpressions: BundleVoiceExpressions | null,
  emotionType: string
): VoiceExpression | null {
  return voiceExpressions?.emotional_expressions?.[emotionType] ?? null;
}
