/**
 * Self-compassion setback processing, Circle of Influence, Accountability,
 * and Habit Audit handlers for habit coaching.
 *
 * @module habit-coaching/accountability-audit-handlers
 */

import { lengthsOf } from '../../utils/reply-for-log.js';
import { getLogger } from '../../utils/safe-logger.js';
import type { PreferenceStorePort } from './behavior-change-handlers.js';
import { ACCOUNTABILITY_TIPS, SELF_COMPASSION_MESSAGES } from './constants.js';
import { detectSetbackPattern } from './helpers.js';
import type { AccountabilitySystem, SetbackLog } from './types.js';

export function handleProcessSetback(
  userId: string,
  store: PreferenceStorePort,
  params: {
    habit: string;
    whatHappened: string;
    currentFeeling: 'ashamed' | 'frustrated' | 'disappointed' | 'hopeless' | 'angry';
    lessonsLearned?: string;
  }
) {
  const setbacks = (store.getUserPreference(userId, 'setbackLog') as SetbackLog[]) || [];
  const setback: SetbackLog = {
    id: `setback_${Date.now()}`,
    habit: params.habit,
    trigger: params.whatHappened,
    feeling: params.currentFeeling,
    lesson: params.lessonsLearned,
    date: new Date().toISOString(),
  };
  setbacks.push(setback);
  store.setUserPreference(userId, 'setbackLog', setbacks);

  const recentSetbacks = setbacks.filter(
    (s) =>
      s.habit === params.habit && Date.now() - new Date(s.date).getTime() < 30 * 24 * 60 * 60 * 1000
  );
  const pattern = detectSetbackPattern(recentSetbacks);

  getLogger().info(
    { userId, ...lengthsOf({ habit: params.habit }), feeling: params.currentFeeling },
    '💝 Setback processed with compassion'
  );

  return {
    compassionMessage: SELF_COMPASSION_MESSAGES[params.currentFeeling],
    reframe: { from: 'I failed', to: "I gathered data about what doesn't work for me" },
    science:
      'Research shows self-compassion leads to faster behavior change than self-criticism. Shame spirals into more unwanted behavior.',
    lesson:
      params.lessonsLearned || 'Every setback reveals something about our triggers and needs.',
    pattern: pattern ? `I notice this tends to happen when: ${pattern}` : null,
    nextStep:
      "The most important thing now is the NEXT action, not the last one. What's one tiny step forward?",
    reminder:
      'Missing once is an accident. Missing twice starts a new pattern. Focus on getting back TODAY.',
  };
}

export function handleAssessCircleOfInfluence(
  userId: string,
  params: {
    concern: string;
    influenceAspects: string[];
    outsideControl: string[];
    actionableSteps: string[];
  }
) {
  getLogger().info(
    { userId, ...lengthsOf({ concern: params.concern }) },
    '🎯 Circle of influence assessed'
  );
  return {
    concern: params.concern,
    analysis: {
      withinInfluence: params.influenceAspects,
      outsideControl: params.outsideControl,
    },
    recommendation: `Focus your energy on: ${params.influenceAspects.slice(0, 2).join(' and ')}`,
    letGo: `Release worry about: ${params.outsideControl.slice(0, 2).join(' and ')}`,
    actions: params.actionableSteps,
    coveyWisdom:
      '"I am not a product of my circumstances. I am a product of my decisions." - Stephen Covey',
    energyTip:
      "Every hour spent worrying about things you can't change is an hour stolen from things you CAN change.",
  };
}

export function handleSetupAccountability(
  userId: string,
  store: PreferenceStorePort,
  params: {
    habit: string;
    accountabilityType: 'partner' | 'group' | 'public' | 'coach' | 'app';
    partnerName?: string;
    checkInSchedule: string;
    consequences?: string;
  }
) {
  const accountability =
    (store.getUserPreference(userId, 'accountabilitySystems') as AccountabilitySystem[]) || [];
  const system: AccountabilitySystem = {
    id: `accountability_${Date.now()}`,
    habit: params.habit,
    type: params.accountabilityType,
    partner: params.partnerName,
    schedule: params.checkInSchedule,
    consequences: params.consequences,
    createdAt: new Date().toISOString(),
  };
  accountability.push(system);
  store.setUserPreference(userId, 'accountabilitySystems', accountability);

  getLogger().info(
    { userId, ...lengthsOf({ habit: params.habit }), type: params.accountabilityType },
    '🤝 Accountability system created'
  );

  return {
    system: {
      habit: params.habit,
      type: params.accountabilityType,
      partner: params.partnerName,
      checkIn: params.checkInSchedule,
    },
    tips: ACCOUNTABILITY_TIPS[params.accountabilityType],
    science:
      "Public commitment increases follow-through by 65%. We're wired to keep promises to others even when we break them to ourselves.",
    messageTemplate: params.partnerName
      ? `"Hey ${params.partnerName}, I'm working on ${params.habit}. Can you check in with me ${params.checkInSchedule}? It would really help me stay on track."`
      : null,
  };
}

export function handleConductHabitAudit(
  userId: string,
  store: PreferenceStorePort,
  params: {
    currentHabits: Array<{
      name: string;
      category: 'good' | 'bad' | 'neutral';
      frequency: string;
      impact: 'high' | 'medium' | 'low';
    }>;
    morningRoutine?: string;
    eveningRoutine?: string;
  }
) {
  store.setUserPreference(userId, 'lastHabitAudit', {
    date: new Date().toISOString(),
    habits: params.currentHabits,
    morningRoutine: params.morningRoutine,
    eveningRoutine: params.eveningRoutine,
  });

  const goodHabits = params.currentHabits.filter((h) => h.category === 'good');
  const badHabits = params.currentHabits.filter((h) => h.category === 'bad');
  const keystoneCandidates = goodHabits.filter((h) => h.impact === 'high');

  getLogger().info(
    { userId, total: params.currentHabits.length, good: goodHabits.length, bad: badHabits.length },
    '📋 Habit audit completed'
  );

  return {
    summary: {
      totalHabits: params.currentHabits.length,
      goodHabits: goodHabits.length,
      badHabits: badHabits.length,
      neutralHabits: params.currentHabits.length - goodHabits.length - badHabits.length,
    },
    keystoneCandidates: keystoneCandidates.map((h) => h.name),
    priorities: {
      protect: goodHabits.filter((h) => h.impact === 'high').map((h) => h.name),
      eliminate: badHabits.filter((h) => h.impact === 'high').map((h) => h.name),
      upgrade: params.currentHabits
        .filter((h) => h.category === 'neutral' && h.impact === 'medium')
        .map((h) => h.name),
    },
    routineAnalysis: {
      morning: params.morningRoutine ? 'Has morning routine' : 'No set morning routine',
      evening: params.eveningRoutine ? 'Has evening routine' : 'No set evening routine',
      recommendation: !params.morningRoutine
        ? 'Start with a simple morning routine - it sets the tone for the day'
        : !params.eveningRoutine
          ? 'Add an evening wind-down routine to protect sleep'
          : 'Great! Both bookend routines in place',
    },
    nextStep:
      badHabits.length > 0 && badHabits[0].impact === 'high'
        ? `Let's work on replacing "${badHabits[0].name}" - it's having the biggest negative impact`
        : goodHabits.length > 0
          ? `Let's strengthen "${keystoneCandidates[0]?.name || goodHabits[0].name}" - it will cascade to other areas`
          : "Let's pick one tiny habit to start building your foundation",
  };
}
