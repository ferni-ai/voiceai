/**
 * Superhuman Foundation & Relationship Hooks
 *
 * Auto-indexing hooks for dreams, life chapters, values alignment, capacity,
 * relationship milestones, seasonal patterns, emotional first aid, predictive
 * insights, and commitment keeping.
 *
 * @module services/data-layer/hooks/superhuman/foundations-hooks
 */

import { createDomainHook, formatDate, formatField, joinNonEmpty } from '../../hook-generator.js';
import type {
  CapacityStateEntity,
  DreamEntity,
  LifeChapterEntity,
  ValuesAlignmentEntity,
} from '../../types.js';

export const onDreamChange = createDomainHook<DreamEntity>({
  storeType: 'superhuman',
  entityType: 'dream',
  contentBuilder: (d) =>
    joinNonEmpty([
      `Dream: ${d.dream}.`,
      `Category: ${d.category}.`,
      formatField('Timeframe', d.timeframe),
      d.steps?.length ? `Steps: ${d.steps.join(', ')}.` : '',
    ]),
  metadataExtractor: (d) => ({
    category: d.category,
    timeframe: d.timeframe,
    status: d.status,
  }),
  shouldSkip: (d) => d.status !== 'active',
});

export const onLifeChapterChange = createDomainHook<LifeChapterEntity>({
  storeType: 'superhuman',
  entityType: 'life_chapter',
  contentBuilder: (c) => {
    const periodStr = c.period
      ? typeof c.period === 'string'
        ? c.period
        : `${formatDate(c.period.start)}${c.period.end ? ` - ${formatDate(c.period.end)}` : ' - present'}`
      : '';
    const themesStr = c.themes?.length ? c.themes.join(', ') : c.theme ? c.theme : '';
    return joinNonEmpty([
      c.title ? `Life chapter: "${c.title}".` : '',
      c.summary,
      periodStr ? `Period: ${periodStr}.` : '',
      themesStr ? `Themes: ${themesStr}.` : '',
      c.keyMoments?.length ? `Key moments: ${c.keyMoments.join('; ')}.` : '',
      c.keyEvents?.length ? `Key events: ${c.keyEvents.join('; ')}.` : '',
      c.lessonsLearned?.length ? `Lessons: ${c.lessonsLearned.join('; ')}.` : '',
    ]);
  },
  metadataExtractor: (c) => ({
    themes: c.themes ?? (c.theme ? [c.theme] : undefined),
    periodStart: c.period && typeof c.period === 'object' ? c.period.start : c.period,
    periodEnd: c.period && typeof c.period === 'object' ? c.period.end : undefined,
    status: c.status,
  }),
});

export const onValuesAlignmentChange = createDomainHook<ValuesAlignmentEntity>({
  storeType: 'superhuman',
  entityType: 'values_alignment',
  contentBuilder: (v) =>
    joinNonEmpty([`Value: ${v.value}.`, `Alignment: ${v.alignment}.`, `Evidence: ${v.evidence}.`]),
  metadataExtractor: (v) => ({
    alignment: v.alignment,
    lastChecked: v.lastChecked,
  }),
});

export const onCapacityStateChange = createDomainHook<CapacityStateEntity>({
  storeType: 'superhuman',
  entityType: 'capacity_state',
  contentBuilder: (c) =>
    joinNonEmpty([
      `Capacity level: ${c.level}.`,
      `Factors: ${c.factors.join(', ')}.`,
      `Recommendation: ${c.recommendation}.`,
    ]),
  metadataExtractor: (c) => ({
    level: c.level,
    timestamp: c.timestamp,
  }),
});

export interface RelationshipMilestoneEntity {
  milestone: string;
  relationship: string;
  significance: string;
  date?: string;
  celebrated?: boolean;
}

export const onRelationshipMilestoneChange = createDomainHook<RelationshipMilestoneEntity>({
  storeType: 'superhuman',
  entityType: 'relationship_milestone',
  contentBuilder: (r) =>
    joinNonEmpty([
      `Relationship milestone: ${r.milestone}.`,
      `With: ${r.relationship}.`,
      `Significance: ${r.significance}.`,
      formatField('Date', r.date),
    ]),
  metadataExtractor: (r) => ({
    relationship: r.relationship,
    celebrated: r.celebrated,
    date: r.date,
  }),
});

export interface SeasonalPatternEntity {
  pattern: string;
  season: 'spring' | 'summer' | 'fall' | 'winter' | 'holiday' | 'anniversary';
  observation: string;
  recommendation?: string;
}

export const onSeasonalPatternChange = createDomainHook<SeasonalPatternEntity>({
  storeType: 'superhuman',
  entityType: 'seasonal_pattern',
  contentBuilder: (s) =>
    joinNonEmpty([
      `Seasonal pattern: ${s.pattern}.`,
      `Season: ${s.season}.`,
      `Observation: ${s.observation}.`,
      formatField('Recommendation', s.recommendation),
    ]),
  metadataExtractor: (s) => ({
    season: s.season,
  }),
});

export interface EmotionalFirstAidEntity {
  situation: string;
  support: string;
  outcome?: string;
  date?: string;
  followUpNeeded?: boolean;
}

export const onEmotionalFirstAidChange = createDomainHook<EmotionalFirstAidEntity>({
  storeType: 'superhuman',
  entityType: 'emotional_first_aid',
  contentBuilder: (e) =>
    joinNonEmpty([
      `Emotional support: ${e.situation}.`,
      `Support provided: ${e.support}.`,
      formatField('Outcome', e.outcome),
    ]),
  metadataExtractor: (e) => ({
    followUpNeeded: e.followUpNeeded,
    date: e.date,
  }),
});

export interface PredictiveInsightEntity {
  prediction: string;
  basis: string;
  confidence: 'low' | 'medium' | 'high';
  timeframe?: string;
  actionSuggestion?: string;
}

export const onPredictiveInsightChange = createDomainHook<PredictiveInsightEntity>({
  storeType: 'superhuman',
  entityType: 'predictive_insight',
  contentBuilder: (p) =>
    joinNonEmpty([
      `Prediction: ${p.prediction}.`,
      `Based on: ${p.basis}.`,
      `Confidence: ${p.confidence}.`,
      formatField('Suggested action', p.actionSuggestion),
    ]),
  metadataExtractor: (p) => ({
    confidence: p.confidence,
    timeframe: p.timeframe,
  }),
});

export interface CommitmentKeeperEntity {
  commitment: string;
  madeOn: string;
  status: 'pending' | 'completed' | 'overdue' | 'forgiven';
  remindersSent?: number;
}

export const onCommitmentKeeperChange = createDomainHook<CommitmentKeeperEntity>({
  storeType: 'superhuman',
  entityType: 'commitment_keeper',
  contentBuilder: (c) =>
    joinNonEmpty([
      `Commitment tracked: ${c.commitment}.`,
      `Made on: ${formatDate(c.madeOn)}.`,
      `Status: ${c.status}.`,
    ]),
  metadataExtractor: (c) => ({
    status: c.status,
    remindersSent: c.remindersSent,
  }),
  shouldSkip: (c) => c.status === 'completed' || c.status === 'forgiven',
});
