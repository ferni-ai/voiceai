/**
 * Coaching & Health Entity Indexing Policies
 *
 * @module services/memory/persistence/policies-coaching-health
 */

import { definePolicies } from './policy-rule.js';

export const COACHING_POLICIES = definePolicies([
  {
    entityType: 'coaching_insight',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['insight', 'context', 'category'],
    ttlDays: 0,
  },
  {
    entityType: 'breakthrough_moment',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['description', 'trigger', 'impact'],
    ttlDays: 0,
  },
  {
    entityType: 'stuck_pattern',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['pattern', 'context', 'frequency', 'attempts'],
    ttlDays: 0,
  },
  {
    entityType: 'reframe_suggestion',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['originalPerspective', 'reframe', 'impact'],
    ttlDays: 365,
  },
  {
    entityType: 'growth_edge',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['area', 'currentState', 'targetState'],
    ttlDays: 0,
  },
  {
    entityType: 'strength_identified',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['strength', 'evidence', 'category'],
    ttlDays: 0,
  },
  {
    entityType: 'blind_spot',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['blindSpot', 'observation', 'impact'],
    ttlDays: 0,
  },
  {
    entityType: 'accountability_item',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 20 },
    contentFields: ['item', 'agreedOn', 'dueDate', 'status'],
    ttlDays: 90,
  },
  {
    entityType: 'behavior_change',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['behavior', 'from', 'to', 'progress'],
    ttlDays: 0,
  },
  {
    entityType: 'motivation_insight',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['insight', 'context', 'motivationType'],
    ttlDays: 0,
  },
]);

export const HEALTH_POLICIES = definePolicies([
  {
    entityType: 'health_goal',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 10 },
    contentFields: ['goal', 'category', 'targetDate', 'progress'],
    ttlDays: 0,
  },
  {
    entityType: 'sleep_pattern',
    priority: 'always',
    conditions: { maxPerUser: 10 },
    contentFields: ['pattern', 'averageHours', 'quality'],
    ttlDays: 90,
  },
  {
    entityType: 'energy_level',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['level', 'timeOfDay', 'factors'],
    ttlDays: 30,
  },
  {
    entityType: 'workout',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['activity', 'duration', 'intensity'],
    ttlDays: 90,
  },
  {
    entityType: 'wellness_checkin',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['mood', 'energy', 'notes', 'stressLevel'],
    ttlDays: 60,
  },
  {
    entityType: 'mental_health_note',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['note', 'category', 'severity', 'coping'],
    ttlDays: 0,
  },
  {
    entityType: 'nutrition_goal',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 10 },
    contentFields: ['goal', 'category', 'currentStatus'],
    ttlDays: 0,
  },
  {
    entityType: 'body_awareness',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['observation', 'bodyPart', 'context'],
    ttlDays: 180,
  },
  {
    entityType: 'stress_trigger',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['trigger', 'context', 'severity', 'copingStrategies'],
    ttlDays: 0,
  },
  {
    entityType: 'recovery_practice',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['practice', 'category', 'effectiveness'],
    ttlDays: 0,
  },
]);
