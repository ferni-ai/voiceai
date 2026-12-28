/**
 * Advanced Cognitive Intelligence System
 *
 * Composes user cognitive style detection, cognitive handoff transfer,
 * multi-step reasoning chains, conflict resolution, learning/knowledge
 * persistence trackers, and relationship-stage cognitive growth profiles.
 */

import {
  clearCognitiveStyleCache,
  detectUserCognitiveStyle,
  getCognitiveStyleCacheStats,
} from './cognitive-style.js';
import { buildCognitiveHandoffContext, type CognitiveHandoffContext } from './cognitive-handoff.js';
import {
  buildReasoningChain,
  detectCognitiveConflict,
  getReasoningChainGuidance,
  type ReasoningStep,
} from './cognitive-reasoning.js';
import {
  flushCognitiveLearning,
  getCognitiveLearningTracker,
  initializeCognitiveLearning,
  type CognitiveLearning,
} from './cognitive-learning-tracker.js';
import {
  flushKnowledgeState,
  getKnowledgeStateTracker,
  initializeKnowledgeState,
} from './cognitive-knowledge-tracker.js';

export {
  buildCognitiveHandoffContext,
  clearCognitiveStyleCache,
  flushCognitiveLearning,
  flushKnowledgeState,
  getCognitiveStyleCacheStats,
  initializeCognitiveLearning,
  initializeKnowledgeState,
  type CognitiveHandoffContext,
  type ReasoningStep,
};

interface CognitiveGrowthProfile {
  relationshipStage: 'stranger' | 'acquaintance' | 'friend' | 'trusted_advisor';
  showReasoningLevel: number;
  adaptationLevel: number;
  shortcutsAllowed: boolean;
  canReferenceHistory: boolean;
}

function getCognitiveGrowthProfile(
  relationshipStage: 'stranger' | 'acquaintance' | 'friend' | 'trusted_advisor',
  sessionCount: number
): CognitiveGrowthProfile {
  switch (relationshipStage) {
    case 'stranger':
      return {
        relationshipStage,
        showReasoningLevel: 0.8,
        adaptationLevel: 0.3,
        shortcutsAllowed: false,
        canReferenceHistory: false,
      };
    case 'acquaintance':
      return {
        relationshipStage,
        showReasoningLevel: 0.6,
        adaptationLevel: 0.5,
        shortcutsAllowed: false,
        canReferenceHistory: sessionCount > 2,
      };
    case 'friend':
      return {
        relationshipStage,
        showReasoningLevel: 0.4,
        adaptationLevel: 0.7,
        shortcutsAllowed: true,
        canReferenceHistory: true,
      };
    case 'trusted_advisor':
      return {
        relationshipStage,
        showReasoningLevel: 0.2,
        adaptationLevel: 0.9,
        shortcutsAllowed: true,
        canReferenceHistory: true,
      };
  }
}

function buildCognitiveGrowthContext(
  profile: CognitiveGrowthProfile,
  cognitivelearning: CognitiveLearning | null
): string {
  const sections: string[] = [`[RELATIONSHIP: ${profile.relationshipStage.toUpperCase()}]`];

  if (profile.showReasoningLevel > 0.6) {
    sections.push('Show your thinking process to build trust.');
  } else if (profile.showReasoningLevel < 0.3) {
    sections.push('You can skip showing all your reasoning - they trust you.');
  }

  if (profile.shortcutsAllowed) {
    sections.push('You can use shorthand and skip basics they already know.');
  }

  if (profile.canReferenceHistory && cognitivelearning) {
    if (cognitivelearning.breakthroughApproaches.length > 0) {
      sections.push(
        `Past breakthroughs with ${cognitivelearning.breakthroughApproaches.join(', ')} approach.`
      );
    }
    if (cognitivelearning.expertiseTopics.length > 0) {
      sections.push(
        `They're knowledgeable about: ${cognitivelearning.expertiseTopics.slice(0, 3).join(', ')}.`
      );
    }
  }

  if (profile.adaptationLevel > 0.7 && cognitivelearning?.userPreferredStyle !== 'unknown') {
    sections.push(`Adapt to their ${cognitivelearning?.userPreferredStyle} thinking style.`);
  }

  return sections.join('\n');
}

export default {
  detectUserCognitiveStyle,
  buildCognitiveHandoffContext,
  buildReasoningChain,
  getReasoningChainGuidance,
  detectCognitiveConflict,
  getCognitiveLearningTracker,
  getKnowledgeStateTracker,
  getCognitiveGrowthProfile,
  buildCognitiveGrowthContext,
};
