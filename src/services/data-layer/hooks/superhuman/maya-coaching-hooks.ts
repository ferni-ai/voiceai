/**
 * Maya Habit Coaching Hooks
 *
 * Auto-indexing hooks for habit DNA, friction points, Four Tendencies profiles,
 * keystone observations, personal-statement anchors, setbacks, and autopsies.
 *
 * @module services/data-layer/hooks/superhuman/maya-coaching-hooks
 */

import { createDomainHook, formatField, joinNonEmpty } from '../../hook-generator.js';

export interface HabitDNAEntity {
  habitName?: string;
  timesStarted?: number;
  timesBroke?: number;
  currentStreak?: number;
  longestStreak?: number;
  commonTriggers?: string[];
  commonBarriers?: string[];
  optimalConditions?: {
    bestTime?: string;
    bestContext?: string;
    bestMood?: string;
  };
  events?: unknown[];
}

export const onHabitDNAChange = createDomainHook<HabitDNAEntity>({
  storeType: 'superhuman',
  entityType: 'habit_dna',
  contentBuilder: (h) =>
    joinNonEmpty([
      h.habitName ? `Habit: ${h.habitName}.` : '',
      h.timesStarted !== undefined || h.timesBroke !== undefined
        ? `Started ${h.timesStarted ?? 0} times, broke ${h.timesBroke ?? 0} times.`
        : '',
      h.currentStreak !== undefined ? `Current streak: ${h.currentStreak}.` : '',
      h.longestStreak !== undefined ? `Longest streak: ${h.longestStreak}.` : '',
      h.commonTriggers?.length ? `Triggers: ${h.commonTriggers.join(', ')}.` : '',
      h.commonBarriers?.length ? `Barriers: ${h.commonBarriers.join(', ')}.` : '',
      h.optimalConditions?.bestTime ? `Best time: ${h.optimalConditions.bestTime}.` : '',
    ]),
  metadataExtractor: (h) => ({
    habitName: h.habitName,
    currentStreak: h.currentStreak,
    timesStarted: h.timesStarted,
    timesBroke: h.timesBroke,
  }),
});

export interface FrictionPointEntity {
  habitName: string;
  frictionType: 'time' | 'location' | 'energy' | 'social' | 'emotional' | 'environmental' | 'other';
  description: string;
  intensity: 'minor' | 'moderate' | 'major';
}

export const onFrictionPointChange = createDomainHook<FrictionPointEntity>({
  storeType: 'superhuman',
  entityType: 'friction_point',
  contentBuilder: (f) =>
    joinNonEmpty([
      `Friction for habit ${f.habitName}: ${f.description}.`,
      `Type: ${f.frictionType}, intensity: ${f.intensity}.`,
    ]),
  metadataExtractor: (f) => ({
    habitName: f.habitName,
    frictionType: f.frictionType,
    intensity: f.intensity,
  }),
});

export interface TendencyProfileEntity {
  primaryTendency?: 'Upholder' | 'Questioner' | 'Obliger' | 'Rebel';
  confidence?: number;
  recentSignals?: string[];
  tendency?: 'Upholder' | 'Questioner' | 'Obliger' | 'Rebel';
  signal?: string;
  context?: string;
}

export const onTendencyProfileChange = createDomainHook<TendencyProfileEntity>({
  storeType: 'superhuman',
  entityType: 'tendency_profile',
  contentBuilder: (t) => {
    const tendency = t.primaryTendency ?? t.tendency;
    const confidenceStr =
      t.confidence !== undefined ? ` (${Math.round(t.confidence * 100)}% confidence)` : '';
    return joinNonEmpty([
      tendency ? `Four Tendencies profile: ${tendency}${confidenceStr}.` : '',
      t.recentSignals?.length ? `Recent signals: ${t.recentSignals.slice(0, 3).join('; ')}.` : '',
      t.signal ? `Signal: ${t.signal}.` : '',
      t.context ? `Context: ${t.context}.` : '',
    ]);
  },
  metadataExtractor: (t) => ({
    primaryTendency: t.primaryTendency ?? t.tendency,
    confidence: t.confidence,
  }),
});

export interface KeystoneObservationEntity {
  primaryHabit: string;
  affectedHabits: string[];
  observation: string;
}

export const onKeystoneObservationChange = createDomainHook<KeystoneObservationEntity>({
  storeType: 'superhuman',
  entityType: 'keystone_habit',
  contentBuilder: (k) =>
    joinNonEmpty([
      `Keystone habit: ${k.primaryHabit}.`,
      `Affects: ${k.affectedHabits.join(', ')}.`,
      `Observation: ${k.observation}.`,
    ]),
  metadataExtractor: (k) => ({
    primaryHabit: k.primaryHabit,
    affectedHabitCount: k.affectedHabits.length,
  }),
});

export interface IdentityStatementEntity {
  statement?: string;
  domain?: string;
  confidence?: 'aspiring' | 'emerging' | 'established' | 'core';
  recordedAt?: string;
}

export const onIdentityStatementChange = createDomainHook<IdentityStatementEntity>({
  storeType: 'superhuman',
  entityType: 'identity_statement',
  contentBuilder: (i) =>
    joinNonEmpty([
      i.statement ? `Identity: "${i.statement}".` : '',
      i.domain || i.confidence
        ? `Domain: ${i.domain ?? 'unknown'}, confidence: ${i.confidence ?? 'unknown'}.`
        : '',
      i.recordedAt ? `Recorded: ${i.recordedAt}.` : '',
    ]),
  metadataExtractor: (i) => ({
    domain: i.domain,
    confidence: i.confidence,
  }),
});

export interface SetbackPatternEntity {
  habitName: string;
  whatHappened: string;
  emotionalTrigger?: string;
}

export const onSetbackPatternChange = createDomainHook<SetbackPatternEntity>({
  storeType: 'superhuman',
  entityType: 'setback_pattern',
  contentBuilder: (s) =>
    joinNonEmpty([
      `Setback for ${s.habitName}: ${s.whatHappened}.`,
      formatField('Emotional trigger', s.emotionalTrigger),
    ]),
  metadataExtractor: (s) => ({
    habitName: s.habitName,
    hasEmotionalTrigger: !!s.emotionalTrigger,
  }),
});

export interface HabitAutopsyEntity {
  habitName: string;
  howLongItLasted?: string;
  causeOfDeath: string;
  lessonsLearned?: string;
  willResurrect?: boolean;
}

export const onHabitAutopsyChange = createDomainHook<HabitAutopsyEntity>({
  storeType: 'superhuman',
  entityType: 'habit_autopsy',
  contentBuilder: (h) =>
    joinNonEmpty([
      `Habit autopsy: ${h.habitName}.`,
      formatField('Duration', h.howLongItLasted),
      `Cause of death: ${h.causeOfDeath}.`,
      formatField('Lessons', h.lessonsLearned),
      h.willResurrect ? 'Will attempt resurrection.' : '',
    ]),
  metadataExtractor: (h) => ({
    habitName: h.habitName,
    willResurrect: h.willResurrect,
  }),
});
