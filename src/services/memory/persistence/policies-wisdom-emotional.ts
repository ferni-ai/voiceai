/**
 * Wisdom, Emotional & Miscellaneous Entity Indexing Policies
 *
 * @module services/memory/persistence/policies-wisdom-emotional
 */

import { definePolicies } from './policy-rule.js';

export const WISDOM_POLICIES = definePolicies([
  {
    entityType: 'life_thesis_component',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['component', 'category', 'description'],
    ttlDays: 0,
  },
  {
    entityType: 'value_statement',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['value', 'meaning', 'evidence'],
    ttlDays: 0,
  },
  {
    entityType: 'purpose_exploration',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['exploration', 'trigger', 'insights'],
    ttlDays: 0,
  },
  {
    entityType: 'wisdom_insight',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['insight', 'source', 'category'],
    ttlDays: 0,
  },
  {
    entityType: 'life_lesson',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['lesson', 'experience', 'applicationArea'],
    ttlDays: 0,
  },
  {
    entityType: 'perspective_shift',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['from', 'to', 'catalyst', 'impact'],
    ttlDays: 0,
  },
  {
    entityType: 'existential_question',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['question', 'context', 'currentThinking'],
    ttlDays: 0,
  },
  {
    entityType: 'legacy_thought',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['thought', 'category', 'significance'],
    ttlDays: 0,
  },
]);

export const EMOTIONAL_POLICIES = definePolicies([
  {
    entityType: 'emotional_pattern',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['pattern', 'triggers', 'frequency', 'impact'],
    ttlDays: 0,
  },
  {
    entityType: 'mood_trigger',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['trigger', 'moodEffect', 'intensity'],
    ttlDays: 0,
  },
  {
    entityType: 'coping_strategy',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['strategy', 'forSituation', 'effectiveness'],
    ttlDays: 0,
  },
  {
    entityType: 'behavioral_trigger',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['trigger', 'behavior', 'context'],
    ttlDays: 0,
  },
  {
    entityType: 'decision_pattern',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['pattern', 'context', 'outcome'],
    ttlDays: 0,
  },
  {
    entityType: 'procrastination_pattern',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['pattern', 'trigger', 'impact'],
    ttlDays: 0,
  },
  {
    entityType: 'anxiety_pattern',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['pattern', 'triggers', 'coping'],
    ttlDays: 0,
  },
  {
    entityType: 'joy_trigger',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['trigger', 'context', 'intensity'],
    ttlDays: 0,
  },
]);

export const MISCELLANEOUS_POLICIES = definePolicies([
  {
    entityType: 'travel_preference',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['preference', 'type', 'notes'],
    ttlDays: 0,
  },
  {
    entityType: 'bucket_list_item',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['item', 'category', 'why'],
    ttlDays: 0,
  },
  {
    entityType: 'home_project',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 20 },
    contentFields: ['project', 'status', 'timeline'],
    ttlDays: 180,
  },
  {
    entityType: 'creative_project',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 20 },
    contentFields: ['project', 'medium', 'status'],
    ttlDays: 0,
  },
  {
    entityType: 'learning_resource',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['resource', 'topic', 'type'],
    ttlDays: 365,
  },
  {
    entityType: 'decision_record',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['decision', 'reasoning', 'outcome'],
    ttlDays: 0,
  },
]);
