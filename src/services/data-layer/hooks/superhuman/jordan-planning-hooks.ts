/**
 * Jordan Planning Services Hooks
 *
 * Auto-indexing hooks for event patterns, guest profiles, detected milestones,
 * event meaning, celebrations, and transition signals.
 *
 * @module services/data-layer/hooks/superhuman/jordan-planning-hooks
 */

import { createDomainHook, formatDate, formatField, joinNonEmpty } from '../../hook-generator.js';

export interface EventPatternEntity {
  eventType: string;
  pattern: string;
  lesson?: string;
}

export const onEventPatternChange = createDomainHook<EventPatternEntity>({
  storeType: 'superhuman',
  entityType: 'event_pattern',
  contentBuilder: (e) =>
    joinNonEmpty([
      `Event pattern for ${e.eventType}: ${e.pattern}.`,
      formatField('Lesson', e.lesson),
    ]),
  metadataExtractor: (e) => ({
    eventType: e.eventType,
  }),
});

export interface GuestProfileEntity {
  name: string;
  dietary?: string;
  accessibility?: string;
  note?: string;
}

export const onGuestProfileChange = createDomainHook<GuestProfileEntity>({
  storeType: 'superhuman',
  entityType: 'guest_profile',
  contentBuilder: (g) =>
    joinNonEmpty([
      `Guest: ${g.name}.`,
      formatField('Dietary', g.dietary),
      formatField('Accessibility', g.accessibility),
      formatField('Notes', g.note),
    ]),
  metadataExtractor: (g) => ({
    hasDietary: !!g.dietary,
    hasAccessibility: !!g.accessibility,
  }),
});

export interface DetectedMilestoneEntity {
  type: string;
  description: string;
  date: string;
  recurring: boolean;
}

export const onDetectedMilestoneChange = createDomainHook<DetectedMilestoneEntity>({
  storeType: 'superhuman',
  entityType: 'detected_milestone',
  contentBuilder: (m) =>
    joinNonEmpty([
      `Milestone: ${m.description} (${m.type}).`,
      `Date: ${formatDate(m.date)}.`,
      m.recurring ? 'Recurring.' : '',
    ]),
  metadataExtractor: (m) => ({
    type: m.type,
    recurring: m.recurring,
    date: m.date,
  }),
});

export interface EventMeaningEntity {
  eventName: string;
  meaning?: string;
  memorableMoment?: string;
  lessonLearned?: string;
}

export const onEventMeaningChange = createDomainHook<EventMeaningEntity>({
  storeType: 'superhuman',
  entityType: 'event_meaning',
  contentBuilder: (e) =>
    joinNonEmpty([
      `Event: ${e.eventName}.`,
      formatField('Meaning', e.meaning),
      formatField('Memorable moment', e.memorableMoment),
      formatField('Lesson', e.lessonLearned),
    ]),
  metadataExtractor: (e) => ({
    eventName: e.eventName,
  }),
});

export interface CelebrationEntity {
  what: string;
  forWhom: 'self' | 'other' | 'both';
  size: 'micro' | 'small' | 'medium' | 'large';
}

export const onCelebrationChange = createDomainHook<CelebrationEntity>({
  storeType: 'superhuman',
  entityType: 'celebration',
  contentBuilder: (c) =>
    joinNonEmpty([`Celebration: ${c.what}.`, `For: ${c.forWhom}, size: ${c.size}.`]),
  metadataExtractor: (c) => ({
    forWhom: c.forWhom,
    size: c.size,
  }),
});

export interface TransitionSignalEntity {
  type: string;
  signal: string;
  strength: 'weak' | 'moderate' | 'strong';
}

export const onTransitionSignalChange = createDomainHook<TransitionSignalEntity>({
  storeType: 'superhuman',
  entityType: 'transition_signal',
  contentBuilder: (t) =>
    joinNonEmpty([`Transition signal for ${t.type}: ${t.signal}.`, `Strength: ${t.strength}.`]),
  metadataExtractor: (t) => ({
    type: t.type,
    strength: t.strength,
  }),
});
