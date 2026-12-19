/**
 * Commitments, Growth & Recovery Tool Chains.
 *
 * @module tools/orchestrator/chains/chains-growth-recovery
 */

import type { ToolChain } from '../composer-types.js';

export const GROWTH_RECOVERY_TOOL_CHAINS: Record<string, ToolChain> = {
  updateCommitment: {
    primary: 'updateCommitment',
    suggestedFollowers: ['checkCommitments', 'celebrationMoment', 'setGoal'],
    contextKeys: ['commitmentId', 'newStatus', 'reaction'],
    typicalEmotion: 'celebratory',
  },

  checkBurnoutRisk: {
    primary: 'checkBurnoutRisk',
    suggestedFollowers: ['logEnergy', 'checkEnergyPatterns', 'assessBurnout'],
    contextKeys: ['risk', 'riskScore', 'factors'],
    typicalEmotion: 'concerned',
  },

  logEnergy: {
    primary: 'logEnergy',
    suggestedFollowers: ['checkEnergyPatterns', 'checkBurnoutRisk', 'restoreEnergy'],
    contextKeys: ['energyLevel', 'factors'],
    typicalEmotion: 'empathetic',
  },

  checkEnergyPatterns: {
    primary: 'checkEnergyPatterns',
    suggestedFollowers: ['logEnergy', 'checkBurnoutRisk', 'assessSleepQuality'],
    contextKeys: ['peakHours', 'lowDays', 'patterns'],
    typicalEmotion: 'neutral',
  },

  checkDreams: {
    primary: 'checkDreams',
    suggestedFollowers: ['findDormantDreams', 'recordDream', 'setGoal'],
    contextKeys: ['dreams', 'filter', 'count'],
    typicalEmotion: 'empathetic',
  },

  findDormantDreams: {
    primary: 'findDormantDreams',
    suggestedFollowers: ['recordDream', 'checkDreams', 'celebrationMoment'],
    contextKeys: ['dormantDreams', 'daysDormant'],
    typicalEmotion: 'empathetic',
  },

  recordDream: {
    primary: 'recordDream',
    suggestedFollowers: ['checkDreams', 'setGoal', 'celebrationMoment'],
    contextKeys: ['statement', 'type'],
    typicalEmotion: 'excited',
  },

  assessMindfulness: {
    primary: 'assessMindfulness',
    suggestedFollowers: [
      'recordContemplativePractice',
      'getDefusionTechnique',
      'groundingExercise',
    ],
    contextKeys: ['overallScore', 'primaryStrength', 'areaForGrowth'],
    typicalEmotion: 'empathetic',
  },

  getDefusionTechnique: {
    primary: 'getDefusionTechnique',
    suggestedFollowers: ['recordContemplativePractice', 'assessMindfulness', 'groundingExercise'],
    contextKeys: ['thoughtPattern', 'technique'],
    typicalEmotion: 'empathetic',
  },

  recordContemplativePractice: {
    primary: 'recordContemplativePractice',
    suggestedFollowers: ['assessMindfulness', 'streakTracker', 'celebrationMoment'],
    contextKeys: ['type', 'durationMinutes', 'quality'],
    typicalEmotion: 'celebratory',
  },

  synthesizeMyLife: {
    primary: 'synthesizeMyLife',
    suggestedFollowers: ['getLifeTrajectory', 'getLifeScore', 'setGoal'],
    contextKeys: ['domains', 'insights', 'risks'],
    typicalEmotion: 'empathetic',
  },

  getLifeTrajectory: {
    primary: 'getLifeTrajectory',
    suggestedFollowers: ['synthesizeMyLife', 'getLifeScore', 'checkDreams'],
    contextKeys: ['currentChapter', 'lifeScore', 'projections'],
    typicalEmotion: 'empathetic',
  },

  getLifeScore: {
    primary: 'getLifeScore',
    suggestedFollowers: ['synthesizeMyLife', 'getLifeTrajectory', 'setGoal'],
    contextKeys: ['overall', 'health', 'career', 'relationships'],
    typicalEmotion: 'neutral',
  },

  checkSeasonalPatterns: {
    primary: 'checkSeasonalPatterns',
    suggestedFollowers: ['upcomingDates', 'suggestEventTiming', 'checkEnergyPatterns'],
    contextKeys: ['patterns', 'season', 'mood'],
    typicalEmotion: 'neutral',
  },

  upcomingDates: {
    primary: 'upcomingDates',
    suggestedFollowers: ['checkSeasonalPatterns', 'suggestEventTiming', 'rememberAboutUser'],
    contextKeys: ['dates', 'daysAhead'],
    typicalEmotion: 'empathetic',
  },

  suggestEventTiming: {
    primary: 'suggestEventTiming',
    suggestedFollowers: ['checkSeasonalPatterns', 'upcomingDates', 'setGoal'],
    contextKeys: ['eventType', 'recommendations'],
    typicalEmotion: 'neutral',
  },

  supportRecoveryJourney: {
    primary: 'supportRecoveryJourney',
    suggestedFollowers: ['trackSobrietyMilestone', 'groundingExercise', 'celebrationMoment'],
    contextKeys: ['stage', 'progress', 'support'],
    typicalEmotion: 'empathetic',
  },

  trackSobrietyMilestone: {
    primary: 'trackSobrietyMilestone',
    suggestedFollowers: ['supportRecoveryJourney', 'celebrationMoment', 'groundingExercise'],
    contextKeys: ['milestone', 'days', 'achievement'],
    typicalEmotion: 'celebratory',
  },

  deEscalateAnxiety: {
    primary: 'deEscalateAnxiety',
    suggestedFollowers: ['groundingExercise', 'breatheWithMe', 'assessBurnout'],
    contextKeys: ['anxietyLevel', 'trigger', 'technique'],
    typicalEmotion: 'concerned',
  },

  assessRelationshipHealth: {
    primary: 'assessRelationshipHealth',
    suggestedFollowers: ['navigateConflict', 'prepareHardConversation', 'deepenFriendship'],
    contextKeys: ['relationship', 'health', 'concerns'],
    typicalEmotion: 'empathetic',
  },

  prepareHardConversation: {
    primary: 'prepareHardConversation',
    suggestedFollowers: ['practiceConversation', 'anticipateResponses', 'buildScript'],
    contextKeys: ['topic', 'person', 'intention'],
    typicalEmotion: 'empathetic',
  },

  anticipateResponses: {
    primary: 'anticipateResponses',
    suggestedFollowers: ['practiceConversation', 'buildScript', 'prepareHardConversation'],
    contextKeys: ['scenario', 'responses', 'preparation'],
    typicalEmotion: 'neutral',
  },

  repairRelationshipRupture: {
    primary: 'repairRelationshipRupture',
    suggestedFollowers: ['makeAmends', 'assessRelationshipHealth', 'celebrationMoment'],
    contextKeys: ['rupture', 'repairSteps', 'relationship'],
    typicalEmotion: 'empathetic',
  },

  makeAmends: {
    primary: 'makeAmends',
    suggestedFollowers: [
      'repairRelationshipRupture',
      'assessRelationshipHealth',
      'celebrationMoment',
    ],
    contextKeys: ['amends', 'sincerity', 'relationship'],
    typicalEmotion: 'empathetic',
  },

  assessEnergyLevel: {
    primary: 'assessEnergyLevel',
    suggestedFollowers: ['suggestEnergyBoost', 'logEnergy', 'checkBurnoutRisk'],
    contextKeys: ['energyLevel', 'factors', 'time'],
    typicalEmotion: 'empathetic',
  },

  suggestEnergyBoost: {
    primary: 'suggestEnergyBoost',
    suggestedFollowers: ['assessEnergyLevel', 'restoreEnergy', 'logEnergy'],
    contextKeys: ['suggestion', 'activity', 'energy'],
    typicalEmotion: 'neutral',
  },
};
