/**
 * Relationships, Neurodivergence & Health Tool Chains.
 *
 * @module tools/orchestrator/chains/chains-relationships-health
 */

import type { ToolChain } from '../composer-types.js';

export const RELATIONSHIPS_HEALTH_TOOL_CHAINS: Record<string, ToolChain> = {
  navigateDatingAnxiety: {
    primary: 'navigateDatingAnxiety',
    suggestedFollowers: ['groundingExercise', 'buildDatingConfidence', 'clarifyDatingGoals'],
    contextKeys: ['anxiety', 'trigger', 'strategy'],
    typicalEmotion: 'empathetic',
  },

  processRejection: {
    primary: 'processRejection',
    suggestedFollowers: ['buildSelfCompassion', 'buildDatingConfidence', 'clarifyDatingGoals'],
    contextKeys: ['rejection', 'feelings', 'reframe'],
    typicalEmotion: 'empathetic',
  },

  navigateEarlyDating: {
    primary: 'navigateEarlyDating',
    suggestedFollowers: ['setBoundary', 'clarifyDatingGoals', 'buildDatingConfidence'],
    contextKeys: ['stage', 'concerns', 'approach'],
    typicalEmotion: 'empathetic',
  },

  understandNeurodivergence: {
    primary: 'understandNeurodivergence',
    suggestedFollowers: [
      'buildNeurodivergentStrategies',
      'navigateNeurodivergentChallenges',
      'celebrateNeurodivergentStrengths',
    ],
    contextKeys: ['type', 'understanding', 'experience'],
    typicalEmotion: 'empathetic',
  },

  buildNeurodivergentStrategies: {
    primary: 'buildNeurodivergentStrategies',
    suggestedFollowers: [
      'navigateNeurodivergentChallenges',
      'celebrateNeurodivergentStrengths',
      'understandNeurodivergence',
    ],
    contextKeys: ['challenge', 'strategy', 'adaptation'],
    typicalEmotion: 'neutral',
  },

  navigateNeurodivergentChallenges: {
    primary: 'navigateNeurodivergentChallenges',
    suggestedFollowers: [
      'buildNeurodivergentStrategies',
      'buildSelfCompassion',
      'understandNeurodivergence',
    ],
    contextKeys: ['challenge', 'support', 'approach'],
    typicalEmotion: 'empathetic',
  },

  celebrateNeurodivergentStrengths: {
    primary: 'celebrateNeurodivergentStrengths',
    suggestedFollowers: ['understandNeurodivergence', 'celebrationMoment', 'wrapUp'],
    contextKeys: ['strength', 'appreciation', 'application'],
    typicalEmotion: 'celebratory',
  },

  assessTraumaReadiness: {
    primary: 'assessTraumaReadiness',
    suggestedFollowers: ['buildSafetyResources', 'groundingExercise', 'processTraumaGently'],
    contextKeys: ['readiness', 'safety', 'support'],
    typicalEmotion: 'empathetic',
  },

  buildSafetyResources: {
    primary: 'buildSafetyResources',
    suggestedFollowers: ['groundingExercise', 'assessTraumaReadiness', 'processTraumaGently'],
    contextKeys: ['resources', 'safety', 'support'],
    typicalEmotion: 'empathetic',
  },

  processTraumaGently: {
    primary: 'processTraumaGently',
    suggestedFollowers: ['groundingExercise', 'buildSafetyResources', 'buildSelfCompassion'],
    contextKeys: ['pacing', 'safety', 'processing'],
    typicalEmotion: 'empathetic',
  },

  navigateTraumaTriggers: {
    primary: 'navigateTraumaTriggers',
    suggestedFollowers: ['groundingExercise', 'buildSafetyResources', 'buildSelfCompassion'],
    contextKeys: ['trigger', 'response', 'safety'],
    typicalEmotion: 'concerned',
  },

  exploreIntimacyNeeds: {
    primary: 'exploreIntimacyNeeds',
    suggestedFollowers: [
      'communicateIntimacyNeeds',
      'buildEmotionalIntimacy',
      'navigateIntimacyFears',
    ],
    contextKeys: ['needs', 'desires', 'understanding'],
    typicalEmotion: 'empathetic',
  },

  communicateIntimacyNeeds: {
    primary: 'communicateIntimacyNeeds',
    suggestedFollowers: ['practiceConversation', 'setBoundary', 'buildEmotionalIntimacy'],
    contextKeys: ['need', 'communication', 'partner'],
    typicalEmotion: 'empathetic',
  },

  buildEmotionalIntimacy: {
    primary: 'buildEmotionalIntimacy',
    suggestedFollowers: ['exploreIntimacyNeeds', 'communicateIntimacyNeeds', 'celebrationMoment'],
    contextKeys: ['connection', 'vulnerability', 'growth'],
    typicalEmotion: 'empathetic',
  },

  navigateIntimacyFears: {
    primary: 'navigateIntimacyFears',
    suggestedFollowers: ['exploreIntimacyNeeds', 'buildSelfCompassion', 'communicateIntimacyNeeds'],
    contextKeys: ['fear', 'source', 'approach'],
    typicalEmotion: 'empathetic',
  },

  manageChronicCondition: {
    primary: 'manageChronicCondition',
    suggestedFollowers: [
      'buildChronicConditionRoutine',
      'processChronicConditionEmotions',
      'navigateFlareUps',
    ],
    contextKeys: ['condition', 'management', 'support'],
    typicalEmotion: 'empathetic',
  },

  buildChronicConditionRoutine: {
    primary: 'buildChronicConditionRoutine',
    suggestedFollowers: ['manageChronicCondition', 'navigateFlareUps', 'celebrationMoment'],
    contextKeys: ['routine', 'adaptation', 'consistency'],
    typicalEmotion: 'neutral',
  },

  processChronicConditionEmotions: {
    primary: 'processChronicConditionEmotions',
    suggestedFollowers: ['buildSelfCompassion', 'manageChronicCondition', 'companionInGrief'],
    contextKeys: ['emotion', 'processing', 'acceptance'],
    typicalEmotion: 'empathetic',
  },

  navigateFlareUps: {
    primary: 'navigateFlareUps',
    suggestedFollowers: ['groundingExercise', 'manageChronicCondition', 'buildSelfCompassion'],
    contextKeys: ['flareUp', 'management', 'support'],
    typicalEmotion: 'concerned',
  },

  exploreMidlifeQuestions: {
    primary: 'exploreMidlifeQuestions',
    suggestedFollowers: ['redefineSuccess', 'processLifeTransition', 'buildMidlifeMeaning'],
    contextKeys: ['questions', 'concerns', 'exploration'],
    typicalEmotion: 'empathetic',
  },

  redefineSuccess: {
    primary: 'redefineSuccess',
    suggestedFollowers: ['buildMidlifeMeaning', 'exploreMidlifeQuestions', 'celebrationMoment'],
    contextKeys: ['oldDefinition', 'newDefinition', 'values'],
    typicalEmotion: 'empathetic',
  },

  processLifeTransition: {
    primary: 'processLifeTransition',
    suggestedFollowers: ['exploreMidlifeQuestions', 'buildSelfCompassion', 'companionInGrief'],
    contextKeys: ['transition', 'feelings', 'processing'],
    typicalEmotion: 'empathetic',
  },

  buildMidlifeMeaning: {
    primary: 'buildMidlifeMeaning',
    suggestedFollowers: ['redefineSuccess', 'setGoal', 'celebrationMoment'],
    contextKeys: ['meaning', 'purpose', 'legacy'],
    typicalEmotion: 'empathetic',
  },

  processBreakupPain: {
    primary: 'processBreakupPain',
    suggestedFollowers: ['navigateBreakupEmotions', 'buildPostBreakupIdentity', 'companionInGrief'],
    contextKeys: ['pain', 'stage', 'support'],
    typicalEmotion: 'empathetic',
  },

  navigateBreakupEmotions: {
    primary: 'navigateBreakupEmotions',
    suggestedFollowers: ['processBreakupPain', 'groundingExercise', 'buildSelfCompassion'],
    contextKeys: ['emotion', 'trigger', 'coping'],
    typicalEmotion: 'empathetic',
  },

  buildPostBreakupIdentity: {
    primary: 'buildPostBreakupIdentity',
    suggestedFollowers: ['setGoal', 'clarifyDatingGoals', 'celebrationMoment'],
    contextKeys: ['identity', 'growth', 'future'],
    typicalEmotion: 'empathetic',
  },

  moveForwardFromBreakup: {
    primary: 'moveForwardFromBreakup',
    suggestedFollowers: ['buildPostBreakupIdentity', 'clarifyDatingGoals', 'celebrationMoment'],
    contextKeys: ['readiness', 'steps', 'growth'],
    typicalEmotion: 'celebratory',
  },

  checkCommitments: {
    primary: 'checkCommitments',
    suggestedFollowers: ['commitmentFollowUp', 'updateCommitment', 'setGoal'],
    contextKeys: ['commitments', 'count', 'status'],
    typicalEmotion: 'neutral',
  },

  commitmentFollowUp: {
    primary: 'commitmentFollowUp',
    suggestedFollowers: ['updateCommitment', 'checkCommitments', 'celebrationMoment'],
    contextKeys: ['followUps', 'urgency', 'tone'],
    typicalEmotion: 'empathetic',
  },
};
