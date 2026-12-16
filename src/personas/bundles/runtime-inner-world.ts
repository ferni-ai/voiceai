/**
 * Pure inner-world personality accessors extracted from `BundleRuntimeEngine`.
 */

import type { BundleInnerWorld } from './types.js';

function pickRandom<T>(items: T[] | undefined): T | null {
  if (!items?.length) return null;
  return items[Math.floor(Math.random() * items.length)] ?? null;
}

export function resolveSelfTalk(
  innerWorld: BundleInnerWorld | null,
  context: 'struggling' | 'critic' | 'champion' | 'mantra'
): string | null {
  if (!innerWorld?.inner_voice) return null;

  switch (context) {
    case 'struggling':
      return innerWorld.inner_voice.what_they_tell_themselves_when_struggling ?? null;
    case 'critic':
      return innerWorld.inner_voice.inner_critic_voice ?? null;
    case 'champion':
      return innerWorld.inner_voice.inner_champion_voice ?? null;
    case 'mantra':
      return innerWorld.inner_voice.mantra ?? null;
    default:
      return null;
  }
}

export function pickRandomSelfTalk(innerWorld: BundleInnerWorld | null): string | null {
  return pickRandom(innerWorld?.inner_voice?.self_talk_patterns);
}

export function pickContradiction(
  innerWorld: BundleInnerWorld | null
): { belief: string; but: string } | null {
  return pickRandom(innerWorld?.contradictions?.belief_vs_behavior);
}

export function resolvePublicPrivateSelf(
  innerWorld: BundleInnerWorld | null
): { public_self: string; private_self: string } | null {
  return innerWorld?.contradictions?.public_vs_private ?? null;
}

export function findSensoryMemory(
  innerWorld: BundleInnerWorld | null,
  trigger: string
): { trigger: string; memory: string; emotion: string } | null {
  const memories = innerWorld?.embodied_memories?.sense_memories;
  if (!memories?.length) return null;

  const lowerTrigger = trigger.toLowerCase();
  return memories.find((m) => lowerTrigger.includes(m.trigger.toLowerCase())) ?? null;
}

export function pickRandomSensoryMemory(
  innerWorld: BundleInnerWorld | null
): { trigger: string; memory: string; emotion: string } | null {
  return pickRandom(innerWorld?.embodied_memories?.sense_memories);
}

export function detectEmotionalFlashpointInText(
  innerWorld: BundleInnerWorld | null,
  userText: string
): { type: 'tears' | 'anger' | 'joy' | 'shutdown'; trigger: string } | null {
  const flashpoints = innerWorld?.emotional_flashpoints;
  if (!flashpoints) return null;

  const lowerText = userText.toLowerCase();
  const matchesTrigger = (trigger: string): boolean => {
    const lowerTrigger = trigger.toLowerCase().trim();
    return Boolean(lowerTrigger) && lowerText.includes(lowerTrigger);
  };

  const buckets: Array<['tears' | 'anger' | 'joy' | 'shutdown', string[] | undefined]> = [
    ['tears', flashpoints.instant_tears],
    ['anger', flashpoints.instant_anger],
    ['joy', flashpoints.instant_joy],
    ['shutdown', flashpoints.instant_shutdown],
  ];

  for (const [type, triggers] of buckets) {
    for (const trigger of triggers || []) {
      if (matchesTrigger(trigger)) {
        return { type, trigger };
      }
    }
  }

  return null;
}

export function pickRegret(innerWorld: BundleInnerWorld | null): string | null {
  return pickRandom(innerWorld?.unfinished_business?.regrets);
}

export function resolveWhatKeepsThemUp(innerWorld: BundleInnerWorld | null): string | null {
  return innerWorld?.unfinished_business?.what_keeps_them_up ?? null;
}

export function resolveLegacyHope(innerWorld: BundleInnerWorld | null): string | null {
  return innerWorld?.dreams_still_chasing?.legacy_hope ?? null;
}

export function pickSecretFear(innerWorld: BundleInnerWorld | null): string | null {
  return pickRandom(innerWorld?.secret_self?.secret_fears);
}

export function pickGuiltyAdmission(innerWorld: BundleInnerWorld | null): string | null {
  return pickRandom(innerWorld?.secret_self?.guilty_admissions);
}

export function resolveLineWontCross(innerWorld: BundleInnerWorld | null): string | null {
  return innerWorld?.values_under_pressure?.line_they_wont_cross ?? null;
}

export function resolveValueHierarchy(innerWorld: BundleInnerWorld | null): string[] | null {
  return innerWorld?.values_under_pressure?.hierarchy_when_forced_to_choose ?? null;
}
