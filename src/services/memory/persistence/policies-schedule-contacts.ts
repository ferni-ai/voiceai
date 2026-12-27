/**
 * Calendar & Contacts Entity Indexing Policies
 *
 * @module services/memory/persistence/policies-schedule-contacts
 */

import { definePolicies } from './policy-rule.js';

export const CALENDAR_POLICIES = definePolicies([
  {
    entityType: 'calendar_event',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 50 },
    contentFields: ['title', 'date', 'time', 'attendees', 'notes'],
    ttlDays: 30,
  },
  {
    entityType: 'meeting_memory',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['meetingTitle', 'keyPoints', 'actionItems'],
    ttlDays: 180,
  },
  {
    entityType: 'recurring_commitment',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['commitment', 'frequency', 'importance'],
    ttlDays: 0,
  },
  {
    entityType: 'calendar_conflict',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 10 },
    contentFields: ['events', 'date'],
    ttlDays: 14,
  },
  {
    entityType: 'meeting_prep',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['meetingTitle', 'prepNotes', 'objectives'],
    ttlDays: 30,
  },
  {
    entityType: 'availability_pattern',
    priority: 'always',
    conditions: { maxPerUser: 10 },
    contentFields: ['pattern', 'dayType', 'timeRange'],
    ttlDays: 0,
  },
  {
    entityType: 'time_block',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 20 },
    contentFields: ['purpose', 'date', 'startTime', 'endTime'],
    ttlDays: 30,
  },
  {
    entityType: 'deadline',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 30 },
    contentFields: ['title', 'date', 'project', 'importance'],
    ttlDays: 14,
  },
]);

export const CONTACTS_POLICIES = definePolicies([
  {
    entityType: 'contact',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['name', 'relationship', 'notes', 'importantDates'],
    ttlDays: 0,
  },
  {
    entityType: 'relationship_note',
    priority: 'always',
    conditions: { maxPerUser: 200 },
    contentFields: ['contactName', 'note', 'context'],
    ttlDays: 365,
  },
  {
    entityType: 'gift_idea',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 50 },
    contentFields: ['forContact', 'idea', 'occasion', 'priceRange'],
    ttlDays: 365,
  },
  {
    entityType: 'important_date',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['contactName', 'date', 'type', 'label'],
    ttlDays: 0,
  },
  {
    entityType: 'contact_interaction',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['contactName', 'interactionType', 'summary'],
    ttlDays: 180,
  },
  {
    entityType: 'relationship_health',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['contactName', 'health', 'observations'],
    ttlDays: 90,
  },
  {
    entityType: 'family_member',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['name', 'relation', 'notes', 'importantInfo'],
    ttlDays: 0,
  },
  {
    entityType: 'friend_memory',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['friendName', 'memory', 'sharedExperience'],
    ttlDays: 0,
  },
  {
    entityType: 'professional_contact',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['name', 'company', 'role', 'relationship'],
    ttlDays: 0,
  },
  {
    entityType: 'communication_preference',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['contactName', 'preferredChannel', 'bestTimes'],
    ttlDays: 0,
  },
]);
