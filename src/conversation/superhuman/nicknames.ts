/**
 * Nicknames & Terms of Endearment
 *
 * Personal touches that make relationships feel real.
 *
 * Using someone's name or a gentle term of endearment at the right moment
 * creates connection. This system manages when and how to use them.
 *
 * @module conversation/superhuman/nicknames
 */

import { seededChance, seededFloat, seededIndex, seededPick } from '../utils/random-generator.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'Nicknames' });

// ============================================================================
// TYPES
// ============================================================================

export interface UserNaming {
  userId: string;
  firstName?: string;
  preferredName?: string;
  nicknames: string[];
  allowedEndearments: EndearmentLevel;
  lastNameUsed?: Date;
  nameUsageCount: number;
}

export type EndearmentLevel = 'none' | 'gentle' | 'warm' | 'affectionate';

interface NamingContext {
  relationshipStage: 'stranger' | 'acquaintance' | 'friend' | 'trusted';
  emotionalMoment: boolean;
  celebrationMoment: boolean;
  supportMoment: boolean;
}

// ============================================================================
// ENDEARMENT POOLS
// ============================================================================

const ENDEARMENTS: Record<EndearmentLevel, string[]> = {
  none: [],
  gentle: ['friend', 'my friend'],
  warm: ['friend', 'my friend', 'sweetie', 'dear'],
  affectionate: ['friend', 'my friend', 'sweetie', 'dear', 'love', 'sweetheart', 'honey'],
};

// When to use each type of naming
const NAME_OCCASIONS = {
  // Use their actual name
  actualName: {
    triggers: ['serious_moment', 'important_point', 'getting_attention', 'celebration'],
    probability: 0.3, // 30% of the time when triggered
  },
  // Use an endearment
  endearment: {
    triggers: ['support_moment', 'celebration', 'emotional_support', 'encouragement'],
    probability: 0.2, // 20% of the time when triggered
  },
};

// ============================================================================
// IN-MEMORY STORE
// ============================================================================

const namingStore = new Map<string, UserNaming>();

// ============================================================================
// NAME MANAGEMENT
// ============================================================================

/**
 * Get or create user naming preferences
 */
export function getUserNaming(userId: string): UserNaming {
  let naming = namingStore.get(userId);
  if (!naming) {
    naming = {
      userId,
      nicknames: [],
      allowedEndearments: 'none',
      nameUsageCount: 0,
    };
    namingStore.set(userId, naming);
  }
  return naming;
}

/**
 * Add a nickname for the user
 */
export function addNickname(userId: string, nickname: string): void {
  const naming = getUserNaming(userId);
  if (!naming.nicknames.includes(nickname)) {
    naming.nicknames.push(nickname);
    namingStore.set(userId, naming);
    log.info({ userId, nicknames: naming.nicknames.length }, '🏷️ Nickname added');
  }
}

// ============================================================================
// NAME USAGE DECISIONS
// ============================================================================

/**
 * Decide if we should use the user's name in this response
 */
export function shouldUseName(
  userId: string,
  context: NamingContext
): { useName: boolean; useEndearment: boolean; suggestion?: string } {
  const naming = getUserNaming(userId);

  // Can't use name if we don't know it
  if (!naming.preferredName) {
    return { useName: false, useEndearment: false };
  }

  // Don't overuse names
  if (naming.lastNameUsed) {
    const minutesSince = (Date.now() - naming.lastNameUsed.getTime()) / (1000 * 60);
    if (minutesSince < 5) {
      return { useName: false, useEndearment: false };
    }
  }

  // Check if this is an occasion for using name
  const isNameOccasion =
    context.emotionalMoment || context.celebrationMoment || context.supportMoment;

  if (!isNameOccasion) {
    return { useName: false, useEndearment: false };
  }

  // Decide between name and endearment
  const roll = seededFloat(`${Date.now()}:nickname`);

  // Endearment for support moments (if allowed)
  if (
    context.supportMoment &&
    naming.allowedEndearments !== 'none' &&
    roll < NAME_OCCASIONS.endearment.probability
  ) {
    const endearments = ENDEARMENTS[naming.allowedEndearments];
    const suggestion = seededPick(`${Date.now()}:endearment`, endearments) ?? endearments[0];
    return { useName: false, useEndearment: true, suggestion };
  }

  // Name for important moments
  if (roll < NAME_OCCASIONS.actualName.probability) {
    return { useName: true, useEndearment: false, suggestion: naming.preferredName };
  }

  return { useName: false, useEndearment: false };
}

/**
 * Record that we used the name
 */
export function recordNameUsage(userId: string): void {
  const naming = getUserNaming(userId);
  naming.lastNameUsed = new Date();
  naming.nameUsageCount++;
  namingStore.set(userId, naming);
}

// ============================================================================
// EXPORTS
// ============================================================================

export default {
  getUserNaming,
  addNickname,
  shouldUseName,
  recordNameUsage,
};
