/**
 * Life Stage, Location, Pets, Property & Legal Entity Indexing Policies
 *
 * @module services/memory/persistence/policies-life-stages
 */

import { definePolicies } from './policy-rule.js';

export const LIFE_STAGE_POLICIES = definePolicies([
  {
    entityType: 'new_parent',
    priority: 'always',
    conditions: { maxPerUser: 5 },
    contentFields: ['babyAge', 'identityStage', 'sleepDeprivation', 'supportNetwork', 'notes'],
    ttlDays: 0,
  },
  {
    entityType: 'empty_nest',
    priority: 'always',
    conditions: { maxPerUser: 5 },
    contentFields: ['childrenMoved', 'adjustmentPhase', 'newPursuit', 'notes'],
    ttlDays: 0,
  },
  {
    entityType: 'infidelity_recovery',
    priority: 'always',
    conditions: { maxPerUser: 3 },
    contentFields: ['role', 'phase', 'trustLevel', 'therapyInvolved', 'notes'],
    ttlDays: 0,
  },
  {
    entityType: 'health_diagnosis',
    priority: 'always',
    conditions: { maxPerUser: 10 },
    contentFields: ['condition', 'severity', 'treatmentPlan', 'emotionalStage', 'notes'],
    ttlDays: 0,
  },
  {
    entityType: 'job_loss',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 5 },
    contentFields: ['reason', 'financialBuffer', 'jobSearchActive', 'identityImpact', 'notes'],
    ttlDays: 365,
  },
  {
    entityType: 'sobriety',
    priority: 'always',
    conditions: { maxPerUser: 5 },
    contentFields: ['substance', 'daysSober', 'supportGroup', 'triggers', 'notes'],
    ttlDays: 0,
  },
  {
    entityType: 'sandwich_generation',
    priority: 'always',
    conditions: { maxPerUser: 3 },
    contentFields: [
      'elderCareNeeds',
      'childCareNeeds',
      'burnoutLevel',
      'supportResources',
      'notes',
    ],
    ttlDays: 0,
  },
  {
    entityType: 'blended_family',
    priority: 'always',
    conditions: { maxPerUser: 3 },
    contentFields: ['stepRelationships', 'challengeAreas', 'integrationProgress', 'notes'],
    ttlDays: 0,
  },
  {
    entityType: 'coming_out',
    priority: 'always',
    conditions: { maxPerUser: 3 },
    contentFields: [
      'identity',
      'audiencesComeOutTo',
      'supportReceived',
      'challengesFaced',
      'notes',
    ],
    ttlDays: 0,
  },
  {
    entityType: 'faith_transition',
    priority: 'always',
    conditions: { maxPerUser: 3 },
    contentFields: ['fromFaith', 'toFaith', 'stage', 'communityImpact', 'notes'],
    ttlDays: 0,
  },
]);

export const LOCATION_POLICIES = definePolicies([
  {
    entityType: 'favorite_place',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['name', 'type', 'location', 'whyLoved', 'memories'],
    ttlDays: 0,
  },
  {
    entityType: 'location_memory',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['place', 'memory', 'emotion', 'significance'],
    ttlDays: 0,
  },
  {
    entityType: 'geographic_preference',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['preferenceType', 'preference', 'reason'],
    ttlDays: 0,
  },
]);

export const PET_POLICIES = definePolicies([
  {
    entityType: 'pet',
    priority: 'always',
    conditions: { maxPerUser: 10 },
    contentFields: ['name', 'species', 'breed', 'personality', 'quirks'],
    ttlDays: 0,
  },
  {
    entityType: 'pet_health',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['petName', 'recordType', 'description', 'nextDue'],
    ttlDays: 365,
  },
  {
    entityType: 'pet_milestone',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['petName', 'milestone', 'type', 'date'],
    ttlDays: 0,
  },
]);

export const PROPERTY_POLICIES = definePolicies([
  {
    entityType: 'vehicle',
    priority: 'always',
    conditions: { maxPerUser: 5 },
    contentFields: ['make', 'model', 'year', 'nickname', 'maintenanceSchedule'],
    ttlDays: 0,
  },
  {
    entityType: 'home_maintenance',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 30 },
    contentFields: ['task', 'category', 'frequency', 'nextDue'],
    ttlDays: 365,
  },
  {
    entityType: 'property_asset',
    priority: 'always',
    conditions: { maxPerUser: 10 },
    contentFields: ['name', 'type', 'address', 'currentValue'],
    ttlDays: 0,
  },
]);

export const LEGAL_POLICIES = definePolicies([
  {
    entityType: 'insurance_policy',
    priority: 'always',
    conditions: { maxPerUser: 15 },
    contentFields: ['type', 'provider', 'coverage', 'expiryDate'],
    ttlDays: 0,
  },
  {
    entityType: 'legal_document',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['type', 'description', 'status', 'lastUpdated'],
    ttlDays: 0,
  },
]);
