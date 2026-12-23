/**
 * Recovery, partial-data, and persona-nuanced trigger templates.
 *
 * @module intelligence/triggers/synthesis-templates/nuanced-persona-templates
 */

import type { LifeContextSnapshot } from '../life-context-snapshot.js';
import type { TriggerConditionResult, TriggerTemplate } from './types.js';

const nuancedPersonaTriggerTemplates: TriggerTemplate[] = [
  // Recovery recognition - bouncing back deserves acknowledgment
  {
    id: 'emerging_from_slump',
    category: 'celebration',
    priority: 'high',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { habits } = snapshot.domains;
      const { goals } = snapshot.domains;
      const matches = !!(
        habits &&
        !habits.inSlump &&
        habits.adherencePercent > 50 &&
        habits.adherencePercent < 70 &&
        goals?.motivationLevel !== 'low'
      );
      return {
        matches,
        confidence: matches ? 0.7 : 0,
        reasoning: `Emerging from slump: ${habits?.adherencePercent}% adherence, motivation not low`,
      };
    },
    suggestedResponses: [
      "You're coming out of that slump. That took real effort.",
      "The climb back up is harder than people think. You're doing it.",
    ],
    recommendedPersona: 'jordan',
    contributingDomains: ['habits', 'goals'],
  },
  {
    id: 'stress_stabilizing',
    category: 'celebration',
    priority: 'medium',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const matches =
        snapshot.overallLoadScore >= 0.4 &&
        snapshot.overallLoadScore <= 0.6 &&
        snapshot.wellbeingScore >= 0.4;
      return {
        matches,
        confidence: matches ? 0.65 : 0,
        reasoning: `Load at ${(snapshot.overallLoadScore * 100).toFixed(0)}%, wellbeing at ${(snapshot.wellbeingScore * 100).toFixed(0)}% - stabilizing`,
      };
    },
    suggestedResponses: [
      'Things are starting to settle. Not easy but happening.',
      'The pressure is easing a bit. Worth noticing.',
    ],
    recommendedPersona: 'ferni',
    contributingDomains: ['sleep', 'calendar', 'goals'],
  },

  // Partial data edge cases - when we only have some domains
  {
    id: 'single_domain_high_stress',
    category: 'support',
    priority: 'medium',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const stressedDomains = snapshot.stressIndicators.filter((i) => i.stressLevel > 0.6);
      const totalDomains = Object.values(snapshot.domains).filter((d) => d !== null).length;
      const matches = stressedDomains.length === 1 && totalDomains <= 2;
      return {
        matches,
        confidence: matches ? 0.6 : 0,
        reasoning: `Single high-stress domain (${stressedDomains[0]?.domain}) with limited context`,
      };
    },
    suggestedResponses: [
      "Something's weighing on you. Want to tell me more about what's going on?",
      "I'm picking up on some stress. Help me understand the full picture.",
    ],
    recommendedPersona: 'ferni',
    contributingDomains: ['unknown'],
  },
  {
    id: 'new_user_encouragement',
    category: 'celebration',
    priority: 'low',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const totalDomains = Object.values(snapshot.domains).filter((d) => d !== null).length;
      const matches =
        totalDomains <= 2 && snapshot.overallLoadScore < 0.4 && snapshot.wellbeingScore > 0.5;
      return {
        matches,
        confidence: matches ? 0.5 : 0,
        reasoning: 'Limited data but positive signals',
      };
    },
    suggestedResponses: [
      "We're still getting to know each other, but things seem good.",
      "Early days, but I like what I'm seeing so far.",
    ],
    recommendedPersona: 'ferni',
    contributingDomains: [],
  },

  // Jordan-specific - milestone and goal nuances
  {
    id: 'goal_plateau',
    category: 'support',
    priority: 'medium',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { goals } = snapshot.domains;
      const matches = !!(
        goals?.overallProgress === 'on_track' && goals.motivationLevel === 'medium'
      );
      return {
        matches,
        confidence: matches ? 0.65 : 0,
        reasoning: 'Goals on track but motivation settling - possible plateau',
      };
    },
    suggestedResponses: [
      "You're on track, but the spark might need some attention.",
      "Progress is happening but maybe feeling automatic? Let's make sure it still feels meaningful.",
    ],
    recommendedPersona: 'jordan',
    contributingDomains: ['goals'],
  },
  {
    id: 'setback_with_effort',
    category: 'support',
    priority: 'high',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { goals } = snapshot.domains;
      const { habits } = snapshot.domains;
      const matches = !!(
        goals?.overallProgress === 'behind' &&
        goals.recentSetbacks.length > 0 &&
        habits &&
        !habits.inSlump &&
        habits.adherencePercent > 50
      );
      return {
        matches,
        confidence: matches ? 0.75 : 0,
        reasoning: 'Setback on goals but habits show continued effort',
      };
    },
    suggestedResponses: [
      "The setback hurts, but you haven't stopped trying. That matters.",
      "Behind on the goal doesn't mean you're not doing the work. I see the effort.",
    ],
    recommendedPersona: 'jordan',
    contributingDomains: ['goals', 'habits'],
  },

  // Nayan-specific - wisdom and existential nuances
  {
    id: 'contemplative_pause',
    category: 'support',
    priority: 'low',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { relationships } = snapshot.domains;
      const { goals } = snapshot.domains;
      const hasThemes = relationships && relationships.existentialThemes.length > 0;
      const noNihilism = relationships && !relationships.existentialThemes.includes('nihilism');
      const matches = !!(
        hasThemes &&
        noNihilism &&
        goals?.motivationLevel !== 'low' &&
        snapshot.overallLoadScore < 0.5
      );
      return {
        matches,
        confidence: matches ? 0.55 : 0,
        reasoning: `Contemplating ${relationships?.existentialThemes.join(', ')} without crisis`,
      };
    },
    suggestedResponses: [
      "Sounds like you're thinking about the bigger picture. That's worth exploring.",
      'Some deeper questions are surfacing. Want to sit with those for a bit?',
    ],
    recommendedPersona: 'nayan',
    contributingDomains: ['relationships', 'goals'],
  },
  {
    id: 'meaning_seeking',
    category: 'support',
    priority: 'medium',
    condition: (snapshot: LifeContextSnapshot): TriggerConditionResult => {
      const { relationships } = snapshot.domains;
      const { goals } = snapshot.domains;
      const matches = !!(
        relationships?.existentialThemes.includes('purpose') && goals?.motivationLevel === 'medium'
      );
      return {
        matches,
        confidence: matches ? 0.7 : 0,
        reasoning: 'Purpose questions with lukewarm motivation',
      };
    },
    suggestedResponses: [
      "Asking 'why' is as important as asking 'what'. Let's explore that.",
      "The purpose question is knocking. That's not a problem - it's an invitation.",
    ],
    recommendedPersona: 'nayan',
    contributingDomains: ['relationships', 'goals'],
  },
];

export { nuancedPersonaTriggerTemplates };
