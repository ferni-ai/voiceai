/**
 * Mindset, Burnout & Digital Wellbeing Tool Chains.
 *
 * @module tools/orchestrator/chains/chains-mindset-wellbeing
 */

import type { ToolChain } from '../composer-types.js';

export const MINDSET_WELLBEING_TOOL_CHAINS: Record<string, ToolChain> = {
  assertiveExpression: {
    primary: 'assertiveExpression',
    suggestedFollowers: ['setBoundary', 'practiceConversation', 'repairAfterAnger'],
    contextKeys: ['feeling', 'need', 'request'],
    typicalEmotion: 'neutral',
  },

  understandProcrastination: {
    primary: 'understandProcrastination',
    suggestedFollowers: ['breakDownTask', 'overcomeProcrastinationBlock', 'buildMomentum'],
    contextKeys: ['task', 'reason', 'pattern'],
    typicalEmotion: 'empathetic',
  },

  breakDownTask: {
    primary: 'breakDownTask',
    suggestedFollowers: ['buildMomentum', 'setTimer', 'celebrationMoment'],
    contextKeys: ['task', 'steps', 'firstStep'],
    typicalEmotion: 'neutral',
  },

  overcomeProcrastinationBlock: {
    primary: 'overcomeProcrastinationBlock',
    suggestedFollowers: ['breakDownTask', 'buildMomentum', 'addressProcrastinationFear'],
    contextKeys: ['block', 'strategy', 'unblocked'],
    typicalEmotion: 'empathetic',
  },

  buildMomentum: {
    primary: 'buildMomentum',
    suggestedFollowers: ['celebrationMoment', 'streakTracker', 'breakDownTask'],
    contextKeys: ['wins', 'momentum', 'next_action'],
    typicalEmotion: 'excited',
  },

  addressProcrastinationFear: {
    primary: 'addressProcrastinationFear',
    suggestedFollowers: ['understandProcrastination', 'breakDownTask', 'groundingExercise'],
    contextKeys: ['fear', 'reframe', 'acceptance'],
    typicalEmotion: 'empathetic',
  },

  createProcrastinationPlan: {
    primary: 'createProcrastinationPlan',
    suggestedFollowers: ['breakDownTask', 'setReminder', 'buildMomentum'],
    contextKeys: ['task', 'plan', 'commitment'],
    typicalEmotion: 'neutral',
  },

  recognizePerfectionism: {
    primary: 'recognizePerfectionism',
    suggestedFollowers: [
      'challengePerfectionistThoughts',
      'embraceGoodEnough',
      'buildSelfCompassion',
    ],
    contextKeys: ['pattern', 'cost', 'awareness'],
    typicalEmotion: 'empathetic',
  },

  challengePerfectionistThoughts: {
    primary: 'challengePerfectionistThoughts',
    suggestedFollowers: ['embraceGoodEnough', 'buildSelfCompassion', 'celebrateProgress'],
    contextKeys: ['thought', 'challenge', 'reframe'],
    typicalEmotion: 'empathetic',
  },

  embraceGoodEnough: {
    primary: 'embraceGoodEnough',
    suggestedFollowers: ['celebrateProgress', 'practiceImperfection', 'buildSelfCompassion'],
    contextKeys: ['situation', 'goodEnough', 'acceptance'],
    typicalEmotion: 'empathetic',
  },

  practiceImperfection: {
    primary: 'practiceImperfection',
    suggestedFollowers: ['embraceGoodEnough', 'celebrateProgress', 'buildSelfCompassion'],
    contextKeys: ['experiment', 'outcome', 'learning'],
    typicalEmotion: 'celebratory',
  },

  buildSelfCompassion: {
    primary: 'buildSelfCompassion',
    suggestedFollowers: ['recognizePerfectionism', 'embraceGoodEnough', 'wrapUp'],
    contextKeys: ['situation', 'compassion', 'kindness'],
    typicalEmotion: 'empathetic',
  },

  celebrateProgress: {
    primary: 'celebrateProgress',
    suggestedFollowers: ['streakTracker', 'embraceGoodEnough', 'wrapUp'],
    contextKeys: ['progress', 'celebration', 'growth'],
    typicalEmotion: 'celebratory',
  },

  assessScreenTime: {
    primary: 'assessScreenTime',
    suggestedFollowers: ['createDigitalBoundaries', 'planDigitalDetox', 'buildHealthyTechHabits'],
    contextKeys: ['screenTime', 'patterns', 'concern'],
    typicalEmotion: 'neutral',
  },

  createDigitalBoundaries: {
    primary: 'createDigitalBoundaries',
    suggestedFollowers: ['buildHealthyTechHabits', 'planDigitalDetox', 'addressDoomscrolling'],
    contextKeys: ['boundary', 'app', 'commitment'],
    typicalEmotion: 'neutral',
  },

  planDigitalDetox: {
    primary: 'planDigitalDetox',
    suggestedFollowers: ['createDigitalBoundaries', 'buildHealthyTechHabits', 'celebrationMoment'],
    contextKeys: ['duration', 'plan', 'alternatives'],
    typicalEmotion: 'empathetic',
  },

  addressDoomscrolling: {
    primary: 'addressDoomscrolling',
    suggestedFollowers: ['createDigitalBoundaries', 'groundingExercise', 'buildHealthyTechHabits'],
    contextKeys: ['trigger', 'pattern', 'alternative'],
    typicalEmotion: 'empathetic',
  },

  buildHealthyTechHabits: {
    primary: 'buildHealthyTechHabits',
    suggestedFollowers: ['createDigitalBoundaries', 'assessScreenTime', 'celebrationMoment'],
    contextKeys: ['habit', 'progress', 'balance'],
    typicalEmotion: 'neutral',
  },

  assessBurnout: {
    primary: 'assessBurnout',
    suggestedFollowers: ['createRecoveryPlan', 'identifyEnergyDrains', 'restoreEnergy'],
    contextKeys: ['level', 'symptoms', 'duration'],
    typicalEmotion: 'concerned',
  },

  createRecoveryPlan: {
    primary: 'createRecoveryPlan',
    suggestedFollowers: ['restoreEnergy', 'setBoundary', 'celebrationMoment'],
    contextKeys: ['plan', 'priorities', 'timeline'],
    typicalEmotion: 'empathetic',
  },

  identifyEnergyDrains: {
    primary: 'identifyEnergyDrains',
    suggestedFollowers: ['setBoundary', 'restoreEnergy', 'createRecoveryPlan'],
    contextKeys: ['drains', 'patterns', 'changes'],
    typicalEmotion: 'empathetic',
  },

  restoreEnergy: {
    primary: 'restoreEnergy',
    suggestedFollowers: ['celebrationMoment', 'assessBurnout', 'buildHealthyTechHabits'],
    contextKeys: ['activity', 'energy', 'restoration'],
    typicalEmotion: 'empathetic',
  },

  rebuildAfterBurnout: {
    primary: 'rebuildAfterBurnout',
    suggestedFollowers: ['setBoundary', 'setGoal', 'celebrationMoment'],
    contextKeys: ['progress', 'newApproach', 'learning'],
    typicalEmotion: 'celebratory',
  },

  exploreBodyImage: {
    primary: 'exploreBodyImage',
    suggestedFollowers: ['challengeBodyThoughts', 'buildBodyGratitude', 'processBodyEmotions'],
    contextKeys: ['feelings', 'patterns', 'awareness'],
    typicalEmotion: 'empathetic',
  },

  challengeBodyThoughts: {
    primary: 'challengeBodyThoughts',
    suggestedFollowers: ['buildBodyGratitude', 'buildSelfCompassion', 'exploreBodyImage'],
    contextKeys: ['thought', 'challenge', 'reframe'],
    typicalEmotion: 'empathetic',
  },

  buildBodyGratitude: {
    primary: 'buildBodyGratitude',
    suggestedFollowers: ['exploreBodyImage', 'buildSelfCompassion', 'celebrationMoment'],
    contextKeys: ['gratitude', 'appreciation', 'function'],
    typicalEmotion: 'empathetic',
  },

  processBodyEmotions: {
    primary: 'processBodyEmotions',
    suggestedFollowers: ['exploreBodyImage', 'buildSelfCompassion', 'groundingExercise'],
    contextKeys: ['emotion', 'trigger', 'processing'],
    typicalEmotion: 'empathetic',
  },

  clarifyDatingGoals: {
    primary: 'clarifyDatingGoals',
    suggestedFollowers: ['buildDatingConfidence', 'navigateDatingAnxiety', 'processRejection'],
    contextKeys: ['goals', 'values', 'clarity'],
    typicalEmotion: 'empathetic',
  },

  buildDatingConfidence: {
    primary: 'buildDatingConfidence',
    suggestedFollowers: ['practiceSmallTalk', 'navigateDatingAnxiety', 'clarifyDatingGoals'],
    contextKeys: ['confidence', 'strengths', 'growth'],
    typicalEmotion: 'empathetic',
  },
};
