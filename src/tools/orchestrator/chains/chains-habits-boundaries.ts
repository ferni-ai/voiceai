/**
 * Habits, Boundaries & Anger Tool Chains.
 *
 * @module tools/orchestrator/chains/chains-habits-boundaries
 */

import type { ToolChain } from '../composer-types.js';

export const HABITS_BOUNDARIES_TOOL_CHAINS: Record<string, ToolChain> = {
  noteEmotionalState: {
    primary: 'noteEmotionalState',
    suggestedFollowers: ['checkIn', 'practiceGratitude', 'addressFinancialAnxiety'],
    contextKeys: ['state', 'context'],
    typicalEmotion: 'empathetic',
  },

  addressFinancialAnxiety: {
    primary: 'addressFinancialAnxiety',
    suggestedFollowers: ['reframeMoneyBelief', 'shareStory', 'wrapUp'],
    contextKeys: ['anxietyType', 'severity'],
    typicalEmotion: 'concerned',
  },

  logHabit: {
    primary: 'logHabit',
    suggestedFollowers: ['awardXP', 'checkStreakMilestone', 'suggestNextHabit'],
    contextKeys: ['habitName', 'streak', 'completed'],
    typicalEmotion: 'celebratory',
  },

  getHabitStats: {
    primary: 'getHabitStats',
    suggestedFollowers: ['provideEncouragement', 'setGoal', 'logHabit'],
    contextKeys: ['habitName', 'streak', 'completionRate'],
    typicalEmotion: 'neutral',
  },

  analyzeSpending: {
    primary: 'analyzeSpending',
    suggestedFollowers: ['findSpendingLeaks', 'rememberMerchant', 'setGoal'],
    contextKeys: ['topCategories', 'totalSpend', 'trends'],
    typicalEmotion: 'neutral',
  },

  checkFinancialHealth: {
    primary: 'checkFinancialHealth',
    suggestedFollowers: ['setGoal', 'addressFinancialAnxiety', 'celebrateMilestone'],
    contextKeys: ['healthScore', 'recommendations'],
    typicalEmotion: 'empathetic',
  },

  draftDifficultMessage: {
    primary: 'draftDifficultMessage',
    suggestedFollowers: ['practiceConversation', 'sendEmail', 'setReminder'],
    contextKeys: ['conversationType', 'recipient', 'draft'],
    typicalEmotion: 'concerned',
  },

  sendEmail: {
    primary: 'sendEmail',
    suggestedFollowers: ['scheduleFollowUp', 'noteInterest', 'checkIn'],
    contextKeys: ['to', 'subject', 'sent'],
    typicalEmotion: 'happy',
  },

  celebrateMilestone: {
    primary: 'celebrateMilestone',
    suggestedFollowers: ['awardBadge', 'shareStory', 'setGoal'],
    contextKeys: ['milestone', 'achievement'],
    typicalEmotion: 'celebratory',
  },

  awardBadge: {
    primary: 'awardBadge',
    suggestedFollowers: ['viewBadgeCollection', 'setGoal', 'wrapUp'],
    contextKeys: ['badgeName', 'rarity'],
    typicalEmotion: 'celebratory',
  },

  wrapUp: {
    primary: 'wrapUp',
    suggestedFollowers: [],
    contextKeys: ['sentiment'],
    typicalEmotion: 'empathetic',
  },

  identifyBoundaryNeeds: {
    primary: 'identifyBoundaryNeeds',
    suggestedFollowers: ['setBoundary', 'practiceBoundaryScript', 'maintainBoundary'],
    contextKeys: ['situation', 'personType', 'feelingDrained'],
    typicalEmotion: 'empathetic',
  },

  setBoundary: {
    primary: 'setBoundary',
    suggestedFollowers: ['practiceBoundaryScript', 'handleBoundaryPushback', 'maintainBoundary'],
    contextKeys: ['boundaryType', 'personType', 'boundary'],
    typicalEmotion: 'empathetic',
  },

  practiceBoundaryScript: {
    primary: 'practiceBoundaryScript',
    suggestedFollowers: ['handleBoundaryPushback', 'setBoundary', 'reflectOnBoundaryGrowth'],
    contextKeys: ['personType', 'script', 'practiced'],
    typicalEmotion: 'neutral',
  },

  handleBoundaryPushback: {
    primary: 'handleBoundaryPushback',
    suggestedFollowers: ['maintainBoundary', 'practiceBoundaryScript', 'setBoundary'],
    contextKeys: ['pushbackType', 'response'],
    typicalEmotion: 'concerned',
  },

  maintainBoundary: {
    primary: 'maintainBoundary',
    suggestedFollowers: ['reflectOnBoundaryGrowth', 'identifyBoundaryNeeds', 'celebrationMoment'],
    contextKeys: ['boundary', 'maintained', 'challenges'],
    typicalEmotion: 'empathetic',
  },

  reflectOnBoundaryGrowth: {
    primary: 'reflectOnBoundaryGrowth',
    suggestedFollowers: ['celebrationMoment', 'setBoundary', 'wrapUp'],
    contextKeys: ['progress', 'insights'],
    typicalEmotion: 'celebratory',
  },

  buildConversationSkills: {
    primary: 'buildConversationSkills',
    suggestedFollowers: ['practiceSmallTalk', 'developListeningSkills', 'navigateSocialAnxiety'],
    contextKeys: ['situation', 'challenge', 'goal'],
    typicalEmotion: 'empathetic',
  },

  practiceSmallTalk: {
    primary: 'practiceSmallTalk',
    suggestedFollowers: ['buildConversationSkills', 'developFriendships', 'networkEffectively'],
    contextKeys: ['scenario', 'practiced', 'confidence'],
    typicalEmotion: 'neutral',
  },

  navigateSocialAnxiety: {
    primary: 'navigateSocialAnxiety',
    suggestedFollowers: ['groundingExercise', 'buildConversationSkills', 'practiceSmallTalk'],
    contextKeys: ['anxietyLevel', 'trigger', 'strategy'],
    typicalEmotion: 'empathetic',
  },

  developListeningSkills: {
    primary: 'developListeningSkills',
    suggestedFollowers: ['buildConversationSkills', 'developFriendships', 'handleAwkwardMoments'],
    contextKeys: ['technique', 'practiced'],
    typicalEmotion: 'neutral',
  },

  developFriendships: {
    primary: 'developFriendships',
    suggestedFollowers: ['practiceSmallTalk', 'networkEffectively', 'celebrationMoment'],
    contextKeys: ['stage', 'approach', 'progress'],
    typicalEmotion: 'empathetic',
  },

  handleAwkwardMoments: {
    primary: 'handleAwkwardMoments',
    suggestedFollowers: ['buildConversationSkills', 'navigateSocialAnxiety', 'practiceSmallTalk'],
    contextKeys: ['situation', 'recovery', 'learned'],
    typicalEmotion: 'empathetic',
  },

  understandAnger: {
    primary: 'understandAnger',
    suggestedFollowers: ['identifyAngerTriggers', 'angerCoolingTechniques', 'transformAngerEnergy'],
    contextKeys: ['angerLevel', 'pattern', 'understanding'],
    typicalEmotion: 'empathetic',
  },

  identifyAngerTriggers: {
    primary: 'identifyAngerTriggers',
    suggestedFollowers: ['understandAnger', 'angerCoolingTechniques', 'preventAngerEscalation'],
    contextKeys: ['trigger', 'pattern', 'context'],
    typicalEmotion: 'empathetic',
  },

  angerCoolingTechniques: {
    primary: 'angerCoolingTechniques',
    suggestedFollowers: ['transformAngerEnergy', 'preventAngerEscalation', 'repairAfterAnger'],
    contextKeys: ['technique', 'effectiveness', 'angerLevel'],
    typicalEmotion: 'empathetic',
  },

  transformAngerEnergy: {
    primary: 'transformAngerEnergy',
    suggestedFollowers: ['angerCoolingTechniques', 'assertiveExpression', 'celebrationMoment'],
    contextKeys: ['activity', 'transformed', 'energy'],
    typicalEmotion: 'neutral',
  },

  preventAngerEscalation: {
    primary: 'preventAngerEscalation',
    suggestedFollowers: ['angerCoolingTechniques', 'identifyAngerTriggers', 'groundingExercise'],
    contextKeys: ['warning_signs', 'strategy', 'prevention'],
    typicalEmotion: 'concerned',
  },

  repairAfterAnger: {
    primary: 'repairAfterAnger',
    suggestedFollowers: ['understandAnger', 'prepareConversation', 'celebrationMoment'],
    contextKeys: ['situation', 'repair_steps', 'relationship'],
    typicalEmotion: 'empathetic',
  },
};
