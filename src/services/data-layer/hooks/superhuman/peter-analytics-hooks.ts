/**
 * Peter Analytics Services Hooks
 *
 * Auto-indexing hooks for blind spots, counterfactuals, pattern predictions,
 * decision scores, correlations, anomalies, and personal insights.
 *
 * @module services/data-layer/hooks/superhuman/peter-analytics-hooks
 */

import { createDomainHook, formatField, joinNonEmpty } from '../../hook-generator.js';

export interface BlindSpotEntity {
  domain: string;
  observation: string;
  evidence?: string;
}

export const onBlindSpotChange = createDomainHook<BlindSpotEntity>({
  storeType: 'superhuman',
  entityType: 'blind_spot',
  contentBuilder: (b) =>
    joinNonEmpty([
      `Blind spot in ${b.domain}: ${b.observation}.`,
      formatField('Evidence', b.evidence),
    ]),
  metadataExtractor: (b) => ({
    domain: b.domain,
  }),
});

export interface CounterfactualEntity {
  originalDecision: string;
  alternativePath: string;
  domain: string;
  outcome?: string;
  lesson?: string;
}

export const onCounterfactualChange = createDomainHook<CounterfactualEntity>({
  storeType: 'superhuman',
  entityType: 'counterfactual',
  contentBuilder: (c) =>
    joinNonEmpty([
      `Counterfactual: Instead of "${c.originalDecision}", what if "${c.alternativePath}"?`,
      `Domain: ${c.domain}.`,
      formatField('Outcome', c.outcome),
      formatField('Lesson', c.lesson),
    ]),
  metadataExtractor: (c) => ({
    domain: c.domain,
  }),
});

export interface PatternPredictionEntity {
  pattern: string;
  domain: string;
  currentTrajectory: 'improving' | 'declining' | 'stable' | 'volatile';
  prediction?: string;
}

export const onPatternPredictionChange = createDomainHook<PatternPredictionEntity>({
  storeType: 'superhuman',
  entityType: 'pattern_prediction',
  contentBuilder: (p) =>
    joinNonEmpty([
      `Pattern: ${p.pattern} in ${p.domain}.`,
      `Trajectory: ${p.currentTrajectory}.`,
      formatField('Prediction', p.prediction),
    ]),
  metadataExtractor: (p) => ({
    domain: p.domain,
    trajectory: p.currentTrajectory,
  }),
});

export interface DecisionScoreEntity {
  decision: string;
  domain: string;
  outcome: 'great' | 'good' | 'neutral' | 'poor' | 'bad';
  lesson?: string;
}

export const onDecisionScoreChange = createDomainHook<DecisionScoreEntity>({
  storeType: 'superhuman',
  entityType: 'decision_score',
  contentBuilder: (d) =>
    joinNonEmpty([
      `Decision: ${d.decision}.`,
      `Domain: ${d.domain}, outcome: ${d.outcome}.`,
      formatField('Lesson', d.lesson),
    ]),
  metadataExtractor: (d) => ({
    domain: d.domain,
    outcome: d.outcome,
  }),
});

export interface CorrelationEntity {
  factor1: string;
  factor2: string;
  relationship: 'positive' | 'negative' | 'complex' | 'unknown';
  strength?: 'weak' | 'moderate' | 'strong';
  insight?: string;
}

export const onCorrelationChange = createDomainHook<CorrelationEntity>({
  storeType: 'superhuman',
  entityType: 'correlation',
  contentBuilder: (c) =>
    joinNonEmpty([
      `Correlation: ${c.factor1} ↔ ${c.factor2}.`,
      `Relationship: ${c.relationship}${c.strength ? ` (${c.strength})` : ''}.`,
      formatField('Insight', c.insight),
    ]),
  metadataExtractor: (c) => ({
    relationship: c.relationship,
    strength: c.strength,
  }),
});

export interface AnomalyEntity {
  anomaly: string;
  domain: string;
  severity: 'info' | 'warning' | 'alert';
  interpretation?: string;
}

export const onAnomalyChange = createDomainHook<AnomalyEntity>({
  storeType: 'superhuman',
  entityType: 'anomaly',
  contentBuilder: (a) =>
    joinNonEmpty([
      `Anomaly in ${a.domain}: ${a.anomaly}.`,
      `Severity: ${a.severity}.`,
      formatField('Interpretation', a.interpretation),
    ]),
  metadataExtractor: (a) => ({
    domain: a.domain,
    severity: a.severity,
  }),
});

export interface InsightEntity {
  insight: string;
  domain: string;
  source: string;
  importance: 'low' | 'medium' | 'high' | 'critical';
}

export const onInsightChange = createDomainHook<InsightEntity>({
  storeType: 'superhuman',
  entityType: 'insight',
  contentBuilder: (i) =>
    joinNonEmpty([
      `Insight: ${i.insight}.`,
      `Domain: ${i.domain}, source: ${i.source}.`,
      `Importance: ${i.importance}.`,
    ]),
  metadataExtractor: (i) => ({
    domain: i.domain,
    importance: i.importance,
    source: i.source,
  }),
});
