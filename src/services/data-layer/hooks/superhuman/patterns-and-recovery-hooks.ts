/**
 * Superhuman Patterns, Recovery & Observations Hooks
 *
 * Auto-indexing hooks for relationship networks, conflict memory, recovery
 * milestones, mood/energy waves, anticipated transitions, and observations.
 *
 * @module services/data-layer/hooks/superhuman/patterns-and-recovery-hooks
 */

import { createDomainHook, formatField, joinNonEmpty } from '../../hook-generator.js';

const DAYS_OF_WEEK = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export interface RelationshipNetworkEntity {
  person: string;
  relationship: string;
  connectionStrength: 'weak' | 'moderate' | 'strong' | 'core';
  lastContact?: string;
  notes?: string;
}

export const onRelationshipNetworkChange = createDomainHook<RelationshipNetworkEntity>({
  storeType: 'superhuman',
  entityType: 'relationship_network',
  contentBuilder: (r) =>
    joinNonEmpty([
      `Person: ${r.person}.`,
      `Relationship: ${r.relationship}.`,
      `Connection strength: ${r.connectionStrength}.`,
      formatField('Notes', r.notes),
    ]),
  metadataExtractor: (r) => ({
    connectionStrength: r.connectionStrength,
    lastContact: r.lastContact,
  }),
});

export interface ConflictMemoryEntity {
  conflict: string;
  parties: string[];
  resolution?: string;
  lessonsLearned?: string;
  status: 'active' | 'resolved' | 'recurring';
}

export const onConflictMemoryChange = createDomainHook<ConflictMemoryEntity>({
  storeType: 'superhuman',
  entityType: 'conflict_memory',
  contentBuilder: (c) =>
    joinNonEmpty([
      `Conflict: ${c.conflict}.`,
      `Parties: ${c.parties.join(', ')}.`,
      `Status: ${c.status}.`,
      formatField('Resolution', c.resolution),
      formatField('Lessons learned', c.lessonsLearned),
    ]),
  metadataExtractor: (c) => ({
    status: c.status,
    parties: c.parties,
  }),
});

export interface RecoveryMilestoneEntity {
  milestone: string;
  recoveryFrom: string;
  significance: string;
  date?: string;
}

export const onRecoveryMilestoneChange = createDomainHook<RecoveryMilestoneEntity>({
  storeType: 'superhuman',
  entityType: 'recovery_milestone',
  contentBuilder: (r) =>
    joinNonEmpty([
      `Recovery milestone: ${r.milestone}.`,
      `Recovering from: ${r.recoveryFrom}.`,
      `Significance: ${r.significance}.`,
    ]),
  metadataExtractor: (r) => ({
    recoveryFrom: r.recoveryFrom,
    date: r.date,
  }),
});

export interface MoodPatternEntity {
  mood: string;
  intensity: number;
  dayOfWeek: number;
  hourOfDay: number;
  context?: string;
}

export const onMoodPatternChange = createDomainHook<MoodPatternEntity>({
  storeType: 'superhuman',
  entityType: 'emotional_pattern',
  contentBuilder: (m) =>
    joinNonEmpty([
      `Mood: ${m.mood} (intensity ${Math.round(m.intensity * 100)}%).`,
      `Day: ${DAYS_OF_WEEK[m.dayOfWeek]}.`,
      `Time: ${m.hourOfDay}:00.`,
      formatField('Context', m.context),
    ]),
  metadataExtractor: (m) => ({
    mood: m.mood,
    intensity: m.intensity,
    dayOfWeek: m.dayOfWeek,
    hourOfDay: m.hourOfDay,
  }),
});

export interface EnergyPatternEntity {
  conversationType: string;
  dayOfWeek: number;
  hourOfDay: number;
  engagement: number;
  outcome: 'positive' | 'neutral' | 'negative';
}

export const onEnergyPatternChange = createDomainHook<EnergyPatternEntity>({
  storeType: 'superhuman',
  entityType: 'capacity_state',
  contentBuilder: (e) =>
    joinNonEmpty([
      `Conversation type: ${e.conversationType}.`,
      `Day: ${DAYS_OF_WEEK[e.dayOfWeek]}.`,
      `Time: ${e.hourOfDay}:00.`,
      `Engagement: ${Math.round(e.engagement * 100)}%.`,
      `Outcome: ${e.outcome}.`,
    ]),
  metadataExtractor: (e) => ({
    conversationType: e.conversationType,
    engagement: e.engagement,
    outcome: e.outcome,
  }),
});

export interface AnticipatedTransitionEntity {
  transition: string;
  confidence: number;
  timeframe?: string;
  triggers: string[];
}

export const onAnticipatedTransitionChange = createDomainHook<AnticipatedTransitionEntity>({
  storeType: 'superhuman',
  entityType: 'anticipated_transition',
  contentBuilder: (a) =>
    joinNonEmpty([
      `Anticipated transition: ${a.transition}.`,
      `Confidence: ${Math.round(a.confidence * 100)}%.`,
      formatField('Timeframe', a.timeframe),
      a.triggers.length ? `Triggers: ${a.triggers.join(', ')}.` : '',
    ]),
  metadataExtractor: (a) => ({
    transition: a.transition,
    confidence: a.confidence,
  }),
  shouldSkip: (a) => a.confidence < 0.3,
});

export interface SuperhumanObservationEntity {
  type:
    | 'linguistic_pattern'
    | 'behavioral_pattern'
    | 'emotional_pattern'
    | 'relationship_pattern'
    | 'timing_pattern';
  observation: string;
  evidenceCount: number;
  confidence: number;
  surfacingPhrase: string;
}

export const onSuperhumanObservationChange = createDomainHook<SuperhumanObservationEntity>({
  storeType: 'superhuman',
  entityType: 'observation',
  contentBuilder: (o) =>
    joinNonEmpty([
      `Observation (${o.type}): ${o.observation}.`,
      `Evidence count: ${o.evidenceCount}, confidence: ${Math.round(o.confidence * 100)}%.`,
      `Surfacing: "${o.surfacingPhrase}".`,
    ]),
  metadataExtractor: (o) => ({
    type: o.type,
    evidenceCount: o.evidenceCount,
    confidence: o.confidence,
  }),
  shouldSkip: (o) => o.confidence < 0.5 || o.evidenceCount < 3,
});
