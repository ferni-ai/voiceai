/**
 * Nayan Wisdom Services Hooks
 *
 * Auto-indexing hooks for paradoxes, enough statements, incubating wisdom,
 * wisdom patterns, legacy statements, and cyclical patterns.
 *
 * @module services/data-layer/hooks/superhuman/nayan-wisdom-hooks
 */

import { createDomainHook, formatField, joinNonEmpty } from '../../hook-generator.js';

export interface ParadoxEntity {
  desire1?: string;
  desire2?: string;
  context?: string;
  status: 'active' | 'resolved' | 'accepted';
  resolutionNotes?: string;
}

export const onParadoxChange = createDomainHook<ParadoxEntity>({
  storeType: 'superhuman',
  entityType: 'paradox',
  contentBuilder: (p) =>
    joinNonEmpty([
      p.desire1 && p.desire2 ? `Paradox: "${p.desire1}" vs "${p.desire2}".` : '',
      formatField('Context', p.context),
      formatField('Resolution', p.resolutionNotes),
      `Status: ${p.status}.`,
    ]),
  metadataExtractor: (p) => ({
    status: p.status,
  }),
  shouldSkip: (p) => p.status === 'resolved',
});

export interface EnoughStatementEntity {
  domain?: string;
  statement?: string;
  wasItEnough?: boolean;
  reachedAt?: string;
  notes?: string;
}

export const onEnoughStatementChange = createDomainHook<EnoughStatementEntity>({
  storeType: 'superhuman',
  entityType: 'enough_statement',
  contentBuilder: (e) =>
    joinNonEmpty([
      e.domain && e.statement ? `Enough statement in ${e.domain}: "${e.statement}".` : '',
      e.wasItEnough !== undefined ? `Was it enough: ${e.wasItEnough ? 'yes' : 'no'}.` : '',
      formatField('Reached at', e.reachedAt),
      formatField('Notes', e.notes),
    ]),
  metadataExtractor: (e) => ({
    domain: e.domain,
    wasItEnough: e.wasItEnough,
  }),
});

export interface IncubatingWisdomEntity {
  question?: string;
  status: 'incubating' | 'ready' | 'resolved';
  insight?: string;
}

export const onIncubatingWisdomChange = createDomainHook<IncubatingWisdomEntity>({
  storeType: 'superhuman',
  entityType: 'incubating_wisdom',
  contentBuilder: (w) =>
    joinNonEmpty([
      w.question ? `Incubating question: "${w.question}".` : '',
      `Status: ${w.status}.`,
      formatField('Insight', w.insight),
    ]),
  metadataExtractor: (w) => ({
    status: w.status,
  }),
  shouldSkip: (w) => w.status === 'resolved',
});

export interface WisdomPatternEntity {
  theme?: string;
  patternType?: 'recurring-question' | 'growth-theme' | 'stuck-point' | 'breakthrough';
  occurrences?: number;
  contexts?: string[];
  lastSeen?: string;
  insight?: string;
}

export const onWisdomPatternChange = createDomainHook<WisdomPatternEntity>({
  storeType: 'superhuman',
  entityType: 'wisdom_pattern',
  contentBuilder: (w) =>
    joinNonEmpty([
      w.theme && w.patternType ? `Wisdom pattern: ${w.theme} (${w.patternType}).` : '',
      w.occurrences !== undefined ? `Occurrences: ${w.occurrences}.` : '',
      formatField('Last seen', w.lastSeen),
      formatField('Insight', w.insight),
    ]),
  metadataExtractor: (w) => ({
    patternType: w.patternType,
    occurrences: w.occurrences,
  }),
});

export interface LegacyStatementEntity {
  statement: string;
  domain: string;
  importance: 'core' | 'significant' | 'emerging';
}

export const onLegacyStatementChange = createDomainHook<LegacyStatementEntity>({
  storeType: 'superhuman',
  entityType: 'legacy_statement',
  contentBuilder: (l) =>
    joinNonEmpty([
      `Legacy goal: "${l.statement}".`,
      `Domain: ${l.domain}, importance: ${l.importance}.`,
    ]),
  metadataExtractor: (l) => ({
    domain: l.domain,
    importance: l.importance,
  }),
});

export interface CyclicalPatternEntity {
  pattern?: string;
  cycle?: 'daily' | 'weekly' | 'monthly' | 'seasonal' | 'annual';
  insight?: string;
  observations?: Array<{ date: string; note: string }>;
  lastObserved?: string;
}

export const onCyclicalPatternChange = createDomainHook<CyclicalPatternEntity>({
  storeType: 'superhuman',
  entityType: 'cyclical_pattern',
  contentBuilder: (c) =>
    joinNonEmpty([
      c.pattern && c.cycle ? `Cyclical pattern: ${c.pattern} (${c.cycle}).` : '',
      c.pattern && !c.cycle ? `Pattern: ${c.pattern}.` : '',
      formatField('Insight', c.insight),
      c.observations?.length ? `Observations: ${c.observations.length} recorded.` : '',
      c.lastObserved ? `Last observed: ${c.lastObserved}.` : '',
    ]),
  metadataExtractor: (c) => ({
    cycle: c.cycle,
  }),
});
