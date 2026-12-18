/**
 * Relationship Aggregate
 *
 * The relationship between the user and the AI.
 * Includes family context and key shared moments.
 */

// ============================================================================
// TYPES
// ============================================================================

/**
 * Relationship stage with the AI
 */
type ProfileRelationshipStage =
  'new_acquaintance' | 'getting_to_know' | 'trusted_advisor' | 'old_friend';

import type {
  EmotionalPattern,
  FamilyMember,
  KeyMoment,
  SharedStory,
} from './shared-core-types.js';
export type { EmotionalPattern, FamilyMember, KeyMoment, SharedStory };

// ============================================================================
// RELATIONSHIP CONTEXT
// ============================================================================

/**
 * Relationship context with a user
 */
export interface RelationshipContext {
  stage: ProfileRelationshipStage;
  familyMembers: FamilyMember[];
  keyMoments: KeyMoment[];
  sharedStories: SharedStory[];
  emotionalPatterns: EmotionalPattern[];
}

// ============================================================================
// FACTORY
// ============================================================================

/**
 * Create default relationship context
 */
export function createRelationshipContext(): RelationshipContext {
  return {
    stage: 'new_acquaintance',
    familyMembers: [],
    keyMoments: [],
    sharedStories: [],
    emotionalPatterns: [],
  };
}

/**
 * Calculate relationship stage based on interaction metrics
 */
export function calculateRelationshipStage(
  totalConversations: number,
  totalMinutesTalked: number,
  keyMoments: KeyMoment[]
): ProfileRelationshipStage {
  const deepMoments = keyMoments.filter((m) => m.emotionalWeight === 'heavy').length;

  if (totalConversations <= 2) {
    return 'new_acquaintance';
  }

  if (totalConversations <= 5 && totalMinutesTalked < 60) {
    return 'getting_to_know';
  }

  if (totalConversations >= 10 && deepMoments >= 3) {
    return 'old_friend';
  }

  if (totalConversations >= 5 || deepMoments >= 1) {
    return 'trusted_advisor';
  }

  return 'getting_to_know';
}
