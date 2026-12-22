/**
 * Trust, Memory Enhancement & Superhuman Entity Indexing Policies
 *
 * @module services/memory/persistence/policies-trust-superhuman
 */

import { definePolicies } from './policy-rule.js';

export const TRUST_POLICIES = definePolicies([
  {
    entityType: 'commitment',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 50 },
    contentFields: ['description', 'madeBy', 'status', 'deadline'],
    ttlDays: 0,
  },
  {
    entityType: 'boundary',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['topic', 'reason', 'severity'],
    ttlDays: 0,
  },
  {
    entityType: 'growth_reflection',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['observation', 'area', 'evidence'],
    ttlDays: 0,
  },
  {
    entityType: 'inside_joke',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['joke', 'context', 'sharedMoment'],
    ttlDays: 365, // enforced in data-layer/index-expiry.ts (a year, #2971)
  },
  {
    entityType: 'small_win',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['win', 'effort', 'celebration'],
    ttlDays: 365,
  },
  {
    entityType: 'thinking_of_you',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['reason', 'trigger', 'message'],
    ttlDays: 180,
  },
  {
    entityType: 'reading_between_lines',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['observation', 'whatWasSaid', 'whatWasNotSaid'],
    ttlDays: 180,
  },
  {
    entityType: 'tonal_memory',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['pattern', 'context', 'emotionalState'],
    ttlDays: 0,
  },
  {
    entityType: 'vulnerability_moment',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['topic', 'context', 'depth'],
    ttlDays: 0,
  },
  {
    entityType: 'trust_milestone',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['milestone', 'significance', 'stage'],
    ttlDays: 0,
  },
  {
    entityType: 'curiosity_mention',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['entity', 'entityType', 'originalContext', 'priority'],
    ttlDays: 90,
  },
  {
    entityType: 'between_session_thinking',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['topic', 'reflection', 'depth', 'emotionalTone'],
    ttlDays: 0,
  },
  {
    entityType: 'persona_growth',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['personaId', 'growthType', 'description', 'userInfluence'],
    ttlDays: 0,
  },
  {
    entityType: 'conversation_texture',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['personaId', 'tone', 'depth', 'rhythm', 'topics', 'energyPattern'],
    ttlDays: 180,
  },
]);

export const SUPERHUMAN_POLICIES = definePolicies([
  {
    entityType: 'dream',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 30 },
    contentFields: ['dream', 'category', 'timeframe', 'steps'],
    ttlDays: 0,
  },
  {
    entityType: 'life_chapter',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['title', 'summary', 'period', 'themes'],
    ttlDays: 0,
  },
  {
    entityType: 'values_alignment',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['value', 'alignment', 'evidence'],
    ttlDays: 0,
  },
  {
    entityType: 'capacity_state',
    priority: 'always',
    conditions: { maxPerUser: 10 },
    contentFields: ['level', 'factors', 'recommendation'],
    ttlDays: 30,
  },
  {
    entityType: 'relationship_milestone',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['milestone', 'relationship', 'significance'],
    ttlDays: 0,
  },
  {
    entityType: 'seasonal_pattern',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['pattern', 'season', 'observation'],
    ttlDays: 0,
  },
  {
    entityType: 'emotional_first_aid',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['situation', 'support', 'outcome'],
    ttlDays: 365,
  },
  {
    entityType: 'predictive_insight',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['prediction', 'basis', 'confidence'],
    ttlDays: 90,
  },
  {
    entityType: 'commitment_keeper',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 30 },
    contentFields: ['commitment', 'madeOn', 'status'],
    ttlDays: 0,
  },
  {
    entityType: 'relationship_network',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['person', 'relationship', 'connectionStrength'],
    ttlDays: 0,
  },
  {
    entityType: 'conflict_memory',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['conflict', 'parties', 'resolution', 'lessonsLearned'],
    ttlDays: 0,
  },
  {
    entityType: 'recovery_milestone',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['milestone', 'recoveryFrom', 'significance'],
    ttlDays: 0,
  },
]);
