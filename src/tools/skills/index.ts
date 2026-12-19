/**
 * Coaching Skill Pack Registry Barrel
 *
 * Pre-seeds core non-callable coaching skill packs and exposes deterministic
 * selection + KV-cache-friendly delta rendering for tool-service and agents.
 *
 * @module tools/skills
 */

import { CORE_COACHING_SKILL_PACKS } from './core-coaching-packs.js';
import {
  SkillPackRegistry,
  type SkillPackMatch,
  type SkillPackQuery,
} from './skill-pack-registry.js';

export const skillPackRegistry = new SkillPackRegistry();
skillPackRegistry.registerMany(CORE_COACHING_SKILL_PACKS);

export function selectCoachingSkillPacks(query: SkillPackQuery): SkillPackMatch[] {
  return skillPackRegistry.select(query);
}

export function renderSkillPackDelta(
  matches: readonly SkillPackMatch[],
  maxChars?: number
): string {
  return skillPackRegistry.renderContextDelta(matches, maxChars);
}

export type { SkillPackQuery };
