/**
 * Core nuanced trigger templates: transitional states, subtle early warnings,
 * and mixed-signal cross-domain patterns.
 *
 * @module intelligence/triggers/synthesis-templates/nuanced-core-templates
 */

import type { LifeContextSnapshot } from '../life-context-snapshot.js';
import type { TriggerConditionResult, TriggerTemplate } from './types.js';

const nuancedCoreTriggerTemplates: TriggerTemplate[] = [
  // Transitional states - things are changing
  {
    id: 'sleep_recovery_in_progress',
    category: 'celebration',
    priority: 'medium',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { sleep } = snapshot.domains;
      const matches = !!(
        sleep &&
        sleep.trend === 'improving' &&
        sleep.averageSleepHours >= 6 &&
        sleep.averageSleepHours < 7
      );
      return {
        matches,
        confidence: matches ? 0.7 : 0,
        reasoning: `Sleep improving to ${sleep?.averageSleepHours.toFixed(1)}h - recovery in progress`,
      };
    },
    suggestedResponses: [
      "Your sleep is trending better. That's not nothing.",
      "I see you're getting more rest. Keep protecting that.",
    ],
    recommendedPersona: 'maya',
    contributingDomains: ['sleep'],
  },
  {
    id: 'habit_streak_at_risk',
    category: 'warning',
    priority: 'medium',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { habits } = snapshot.domains;
      const matches = !!(
        habits &&
        !habits.inSlump &&
        habits.streaksAtRisk > 0 &&
        habits.adherencePercent >= 50 &&
        habits.adherencePercent < 70
      );
      return {
        matches,
        confidence: matches ? 0.65 : 0,
        reasoning: `${habits?.streaksAtRisk} streaks at risk, adherence at ${habits?.adherencePercent}%`,
      };
    },
    suggestedResponses: [
      'A few of your streaks are getting wobbly. Small course correction?',
      'Notice some habits slipping. Not a crisis - just worth catching early.',
    ],
    recommendedPersona: 'maya',
    contributingDomains: ['habits'],
  },
  {
    id: 'motivation_recovering',
    category: 'celebration',
    priority: 'medium',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { goals } = snapshot.domains;
      const { habits } = snapshot.domains;
      const matches = !!(
        goals?.motivationLevel === 'medium' &&
        goals.overallProgress !== 'behind' &&
        habits &&
        !habits.inSlump
      );
      return {
        matches,
        confidence: matches ? 0.65 : 0,
        reasoning: 'Motivation at medium level with stable habits - potentially recovering',
      };
    },
    suggestedResponses: [
      "Feels like you're finding your rhythm again.",
      'The energy is coming back. I can hear it.',
    ],
    recommendedPersona: 'jordan',
    contributingDomains: ['goals', 'habits'],
  },

  // Subtle early warnings - catching things before they are problems
  {
    id: 'calendar_creep',
    category: 'warning',
    priority: 'low',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { calendar } = snapshot.domains;
      const matches = !!(
        calendar &&
        !calendar.isOverloaded &&
        calendar.scheduleDensity > 50 &&
        calendar.scheduleDensity < 70 &&
        calendar.freeTimeHours < 4
      );
      return {
        matches,
        confidence: matches ? 0.6 : 0,
        reasoning: `Schedule at ${calendar?.scheduleDensity}% density, only ${calendar?.freeTimeHours}h free`,
      };
    },
    suggestedResponses: [
      'Your calendar is filling up. Not a problem yet, but worth noticing.',
      'Starting to see less white space in your schedule.',
    ],
    recommendedPersona: 'alex',
    contributingDomains: ['calendar'],
  },
  {
    id: 'relationship_drift',
    category: 'connection',
    priority: 'low',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { relationships } = snapshot.domains;
      const matches = !!(
        relationships &&
        !relationships.isolationSignals &&
        relationships.relationshipHealth === 'stable' &&
        relationships.relationshipConcerns.length > 0 &&
        relationships.relationshipConcerns.length <= 2
      );
      return {
        matches,
        confidence: matches ? 0.55 : 0,
        reasoning: `Relationships stable but ${relationships?.relationshipConcerns.length} concern(s) present`,
      };
    },
    suggestedResponses: [
      'Relationships seem fine, but there might be something worth checking on.',
      'Everything seems okay with the people in your life... anything on your mind there?',
    ],
    recommendedPersona: 'nayan',
    contributingDomains: ['relationships'],
  },
  {
    id: 'financial_background_concern',
    category: 'warning',
    priority: 'low',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { finance } = snapshot.domains;
      const matches = !!(
        finance &&
        !finance.expressedAnxiety &&
        finance.stressLevel === 'moderate' &&
        finance.concernTopics.length > 0
      );
      return {
        matches,
        confidence: matches ? 0.6 : 0,
        reasoning: `Financial concerns (${finance?.concernTopics.join(', ')}) at moderate stress`,
      };
    },
    suggestedResponses: [
      'Some money thoughts in the background. Anything worth talking through?',
      "I notice some financial concerns. They don't have to wait until they're urgent.",
    ],
    recommendedPersona: 'peter',
    contributingDomains: ['finance'],
  },

  // Mixed signals - one area thriving while another struggles
  {
    id: 'work_life_imbalance',
    category: 'warning',
    priority: 'medium',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { calendar } = snapshot.domains;
      const { relationships } = snapshot.domains;
      const { goals } = snapshot.domains;
      const matches = !!(
        calendar?.isOverloaded &&
        goals?.overallProgress !== 'behind' &&
        (relationships?.relationshipHealth === 'strained' || relationships?.isolationSignals)
      );
      return {
        matches,
        confidence: matches ? 0.75 : 0,
        reasoning: 'Professional momentum but relationships showing strain',
      };
    },
    suggestedResponses: [
      "You're crushing it at work, but the relationships might need a little oxygen.",
      'Momentum on goals is great. Worth checking if anyone important feels left behind.',
    ],
    recommendedPersona: 'nayan',
    contributingDomains: ['calendar', 'goals', 'relationships'],
  },
  {
    id: 'physical_vs_mental',
    category: 'support',
    priority: 'medium',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { sleep } = snapshot.domains;
      const { habits } = snapshot.domains;
      const { relationships } = snapshot.domains;
      const matches = !!(
        sleep &&
        sleep.averageSleepHours >= 7 &&
        habits &&
        habits.adherencePercent > 70 &&
        (relationships?.isolationSignals || relationships?.relationshipHealth === 'strained')
      );
      return {
        matches,
        confidence: matches ? 0.7 : 0,
        reasoning: 'Strong physical habits but emotional/relational signals present',
      };
    },
    suggestedResponses: [
      'Body is being taken care of. Heart might need some attention too.',
      'The physical habits are strong. How are you doing... inside?',
    ],
    recommendedPersona: 'ferni',
    contributingDomains: ['sleep', 'habits', 'relationships'],
  },
];

export { nuancedCoreTriggerTemplates };
