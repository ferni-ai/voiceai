/**
 * Behavior-change framework handlers: Four Tendencies, Identity Shifts,
 * Bad Habit Breaking, Environment Design, and Temptation Bundling.
 *
 * @module habit-coaching/behavior-change-handlers
 */

import { lengthsOf } from '../../utils/reply-for-log.js';
import { getLogger } from '../../utils/safe-logger.js';
import {
  ENVIRONMENT_BREAK_STRATEGIES,
  ENVIRONMENT_BUILD_STRATEGIES,
  FOUR_TENDENCIES_STRATEGIES,
} from './constants.js';
import { generateFrictionTips } from './helpers.js';
import { getUserCoachData } from './storage.js';
import type {
  EnvironmentDesign,
  FourTendency,
  HabitBreakPlan,
  IdentityShift,
  LifeDomain,
  TemptationBundle,
} from './types.js';

export interface PreferenceStorePort {
  getUserPreference: (userId: string, key: string) => unknown;
  setUserPreference: (userId: string, key: string, value: unknown) => void;
}

export function handleAssessFourTendencies(
  userId: string,
  store: PreferenceStorePort,
  params: { tendency: FourTendency; evidence?: string }
) {
  getUserCoachData(userId);
  store.setUserPreference(userId, 'fourTendency', params.tendency);
  if (params.evidence) {
    store.setUserPreference(userId, 'fourTendencyEvidence', params.evidence);
  }

  const strategies = FOUR_TENDENCIES_STRATEGIES[params.tendency];
  getLogger().info({ userId, tendency: params.tendency }, '🎭 Four Tendencies assessed');

  return {
    tendency: strategies.name,
    description: strategies.description,
    habitStrategies: strategies.habitStrategies,
    avoidances: strategies.avoid,
    motivationTip: strategies.motivationTip,
    message: `Understanding that you're a ${strategies.name} is huge! This tells me exactly how to help you build habits that stick.`,
  };
}

export function handleCreateIdentityShift(
  userId: string,
  store: PreferenceStorePort,
  params: {
    currentBelief: string;
    desiredIdentity: string;
    domain: LifeDomain;
    smallProofs: string[];
  }
) {
  const identityShifts =
    (store.getUserPreference(userId, 'identityShifts') as IdentityShift[]) || [];
  const newShift: IdentityShift = {
    id: `identity_${Date.now()}`,
    from: params.currentBelief,
    to: params.desiredIdentity,
    domain: params.domain,
    proofs: params.smallProofs,
    createdAt: new Date().toISOString(),
    evidenceLog: [],
  };
  identityShifts.push(newShift);
  store.setUserPreference(userId, 'identityShifts', identityShifts);

  getLogger().info(
    {
      userId,
      ...lengthsOf({
        currentBelief: params.currentBelief,
        desiredIdentity: params.desiredIdentity,
      }),
    },
    '🦋 Identity shift created'
  );

  return {
    transformation: { from: params.currentBelief, to: params.desiredIdentity },
    mantra: `Every time you ${params.smallProofs[0]}, you cast a vote for being "${params.desiredIdentity}"`,
    proofActions: params.smallProofs,
    science:
      "Identity change works because every action is a vote for the type of person you want to become. Habits are not about HAVING something, they're about BECOMING someone.",
    nextStep: `This week, try to do "${params.smallProofs[0]}" just once. That one action is evidence for your new identity.`,
  };
}

export function handleBreakBadHabit(
  userId: string,
  store: PreferenceStorePort,
  params: {
    badHabit: string;
    currentCue: string;
    actualReward: string;
    replacementRoutine: string;
    frictionStrategies?: string[];
  }
) {
  const frictionStrategies = params.frictionStrategies ?? [];
  const habitBreaks = (store.getUserPreference(userId, 'habitBreaks') as HabitBreakPlan[]) || [];
  const plan: HabitBreakPlan = {
    id: `break_${Date.now()}`,
    badHabit: params.badHabit,
    cue: params.currentCue,
    actualReward: params.actualReward,
    replacement: params.replacementRoutine,
    frictionAdded: frictionStrategies,
    startDate: new Date().toISOString(),
    relapseLog: [],
    successStreak: 0,
  };
  habitBreaks.push(plan);
  store.setUserPreference(userId, 'habitBreaks', habitBreaks);

  getLogger().info(
    {
      userId,
      ...lengthsOf({ badHabit: params.badHabit, replacementRoutine: params.replacementRoutine }),
    },
    '🔄 Bad habit break plan created'
  );

  return {
    plan: {
      habit: params.badHabit,
      trigger: params.currentCue,
      realNeed: params.actualReward,
      newResponse: params.replacementRoutine,
    },
    goldenRule: `When ${params.currentCue}, instead of ${params.badHabit}, I will ${params.replacementRoutine} because I really need ${params.actualReward}.`,
    frictionTips:
      frictionStrategies.length > 0 ? frictionStrategies : generateFrictionTips(params.badHabit),
    science:
      'Bad habits are hard to break because they serve a real purpose. The secret is finding a healthier way to meet the same need.',
    compassionReminder:
      'If you slip, that\'s data not failure. Ask: "What was I really needing in that moment?"',
  };
}

export function handleDesignEnvironment(
  userId: string,
  store: PreferenceStorePort,
  params: {
    habit: string;
    habitType: 'build' | 'break';
    currentEnvironment: string;
    suggestedChanges: string[];
  }
) {
  const envDesigns =
    (store.getUserPreference(userId, 'environmentDesigns') as EnvironmentDesign[]) || [];
  const design: EnvironmentDesign = {
    id: `env_${Date.now()}`,
    habit: params.habit,
    type: params.habitType,
    currentSetup: params.currentEnvironment,
    changes: params.suggestedChanges,
    implemented: [],
    createdAt: new Date().toISOString(),
  };
  envDesigns.push(design);
  store.setUserPreference(userId, 'environmentDesigns', envDesigns);

  const strategies =
    params.habitType === 'build' ? ENVIRONMENT_BUILD_STRATEGIES : ENVIRONMENT_BREAK_STRATEGIES;
  getLogger().info(
    { userId, ...lengthsOf({ habit: params.habit }), type: params.habitType },
    '🏠 Environment design created'
  );

  return {
    habit: params.habit,
    designType: params.habitType === 'build' ? 'Make it easy' : 'Make it hard',
    changes: params.suggestedChanges,
    principles: strategies,
    science:
      "We don't rise to the level of our goals, we fall to the level of our systems. Your environment IS your system.",
    oneThingToday: params.suggestedChanges[0],
  };
}

export function handleCreateTemptationBundle(
  userId: string,
  store: PreferenceStorePort,
  params: { needToDo: string; wantToDo: string; bundleRule: string }
) {
  const bundles =
    (store.getUserPreference(userId, 'temptationBundles') as TemptationBundle[]) || [];
  const bundle: TemptationBundle = {
    id: `bundle_${Date.now()}`,
    needToDo: params.needToDo,
    wantToDo: params.wantToDo,
    rule: params.bundleRule,
    createdAt: new Date().toISOString(),
    usageLog: [],
  };
  bundles.push(bundle);
  store.setUserPreference(userId, 'temptationBundles', bundles);

  getLogger().info(
    { userId, ...lengthsOf({ needToDo: params.needToDo, wantToDo: params.wantToDo }) },
    '🎁 Temptation bundle created'
  );

  return {
    bundle: { task: params.needToDo, reward: params.wantToDo, rule: params.bundleRule },
    formula: `"I will only [${params.wantToDo}] while [${params.needToDo}]"`,
    science:
      'Temptation bundling works by creating a real-time reward for behaviors with delayed benefits. Your brain starts associating the hard thing with pleasure.',
    tip: 'The key is being strict about the rule. The guilty pleasure ONLY happens with the habit.',
  };
}
