/**
 * Core Domain Entity Indexing Policies
 *
 * Semantic indexing policies for productivity, financial, and life data entities.
 *
 * @module services/memory/persistence/policies-core
 */

import { definePolicies } from './policy-rule.js';

export const PRODUCTIVITY_POLICIES = definePolicies([
  {
    entityType: 'habit',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 20 },
    contentFields: ['name', 'description', 'frequency', 'streakCurrent'],
    ttlDays: 0,
  },
  {
    entityType: 'task',
    priority: 'important_only',
    conditions: { activeOnly: true, importantOnly: true, maxPerUser: 15 },
    contentFields: ['title', 'description', 'priority', 'dueDate'],
    ttlDays: 30,
  },
  {
    entityType: 'routine',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 10 },
    contentFields: ['name', 'description', 'timeOfDay', 'steps'],
    ttlDays: 0,
  },
  {
    entityType: 'bill',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 20 },
    contentFields: ['name', 'amount', 'dueDate', 'frequency'],
    ttlDays: 60,
  },
  {
    entityType: 'medication',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 20 },
    contentFields: ['name', 'dosage', 'frequency', 'purpose'],
    ttlDays: 0,
  },
  {
    entityType: 'package',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 10 },
    contentFields: ['description', 'carrier', 'expectedDate'],
    ttlDays: 30,
  },
]);

export const FINANCIAL_POLICIES = definePolicies([
  {
    entityType: 'budget',
    priority: 'always',
    conditions: { maxPerUser: 5 },
    contentFields: ['name', 'monthlyLimit', 'spent', 'remaining', 'categories'],
    ttlDays: 0,
  },
  {
    entityType: 'savings_goal',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 10 },
    contentFields: ['name', 'targetAmount', 'currentAmount', 'deadline', 'priority'],
    ttlDays: 0,
  },
  {
    entityType: 'subscription',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 30 },
    contentFields: ['name', 'amount', 'frequency', 'category', 'usefulness'],
    ttlDays: 90,
  },
  {
    entityType: 'spending_trigger',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['trigger', 'emotion', 'category', 'frequency'],
    ttlDays: 0,
  },
  {
    entityType: 'investment',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['name', 'type', 'value', 'allocation'],
    ttlDays: 0,
  },
  {
    entityType: 'debt',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 15 },
    contentFields: ['name', 'amount', 'interestRate', 'minimumPayment'],
    ttlDays: 0,
  },
]);

export const LIFE_DATA_POLICIES = definePolicies([
  {
    entityType: 'milestone',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 10 },
    contentFields: ['name', 'category', 'status', 'targetDate', 'notes'],
    ttlDays: 0,
  },
  {
    entityType: 'life_goal',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 15 },
    contentFields: ['title', 'description', 'category', 'timeframe', 'progress'],
    ttlDays: 0,
  },
  {
    entityType: 'retirement_plan',
    priority: 'always',
    conditions: { maxPerUser: 3 },
    contentFields: ['style', 'targetAge', 'monthlyTarget', 'currentSavings', 'vision'],
    ttlDays: 0,
  },
  {
    entityType: 'note',
    priority: 'never',
    conditions: {},
    contentFields: [],
    ttlDays: 0,
  },
  {
    entityType: 'journal',
    priority: 'important_only',
    conditions: { maxPerUser: 50 },
    contentFields: ['title', 'content', 'mood', 'tags'],
    ttlDays: 365,
  },
  {
    entityType: 'trip',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 5 },
    contentFields: ['destination', 'startDate', 'endDate', 'purpose'],
    ttlDays: 90,
  },
]);
