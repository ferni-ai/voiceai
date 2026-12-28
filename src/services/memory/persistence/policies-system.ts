/**
 * System, Learning, Outreach, Persona & Conversation Entity Indexing Policies
 *
 * @module services/memory/persistence/policies-system
 */

import { definePolicies } from './policy-rule.js';

export const SUPPORT_POLICIES = definePolicies([
  {
    entityType: 'crisis_episode',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: [
      'description',
      'type',
      'severity',
      'resolution',
      'whatHelped',
      'lessonsLearned',
    ],
    ttlDays: 0,
  },
  {
    entityType: 'support_received',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['from', 'type', 'description', 'impact'],
    ttlDays: 0,
  },
]);

export const LEARNING_POLICIES = definePolicies([
  {
    entityType: 'user_correction',
    priority: 'always',
    conditions: { maxPerUser: 200 },
    contentFields: ['whatFerniSaid', 'whatUserCorrected', 'correctInformation', 'category'],
    ttlDays: 0,
  },
  {
    entityType: 'implicit_preference',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['preference', 'category', 'evidence', 'confidence'],
    ttlDays: 0,
  },
]);

export const OUTREACH_HISTORY_POLICIES = definePolicies([
  {
    entityType: 'outreach_attempt',
    priority: 'always',
    conditions: { maxPerUser: 500 },
    contentFields: ['type', 'channel', 'reason', 'status', 'triggeredBy'],
    ttlDays: 365,
  },
  {
    entityType: 'outreach_response',
    priority: 'always',
    conditions: { maxPerUser: 500 },
    contentFields: ['responseType', 'sentiment', 'feedback', 'ledToSession'],
    ttlDays: 365,
  },
  {
    entityType: 'outreach_preference',
    priority: 'always',
    conditions: { maxPerUser: 5 },
    contentFields: ['preferredChannels', 'preferredTimes', 'frequency', 'doNotDisturb'],
    ttlDays: 0,
  },
]);

export const PERSONA_INTERACTION_POLICIES = definePolicies([
  {
    entityType: 'persona_affinity',
    priority: 'always',
    conditions: { maxPerUser: 10 },
    contentFields: ['personaId', 'personaName', 'affinityScore', 'topTopics', 'emotionalResonance'],
    ttlDays: 0,
  },
  {
    entityType: 'handoff_preference',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['fromPersona', 'toPersona', 'triggerTopics', 'userApproved'],
    ttlDays: 0,
  },
  {
    entityType: 'persona_interaction_history',
    priority: 'always',
    conditions: { maxPerUser: 200 },
    contentFields: ['personaId', 'interactionType', 'topics', 'sentiment', 'outcome'],
    ttlDays: 365,
  },
]);

export const CONVERSATION_SYSTEM_POLICIES = definePolicies([
  {
    entityType: 'conversation_thread',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 20 },
    contentFields: ['topic', 'emotionalContext', 'participantAgents'],
    ttlDays: 30,
  },
  {
    entityType: 'voice_biomarker',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['emotion', 'voiceFeatures', 'context', 'insights'],
    ttlDays: 30,
  },
  {
    entityType: 'session_summary',
    priority: 'always',
    conditions: { maxPerUser: 500 },
    contentFields: ['summary', 'keyTopics', 'emotionalArc', 'promises', 'breakthroughs'],
    ttlDays: 0,
  },
  {
    entityType: 'pattern_insight',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['pattern', 'category', 'evidence', 'significance'],
    ttlDays: 0,
  },
  {
    entityType: 'behavioral_pattern',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['behavior', 'trigger', 'frequency', 'impact', 'observations'],
    ttlDays: 0,
  },
  {
    entityType: 'cross_session_thread',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['topic', 'evolution', 'emotionalSignificance'],
    ttlDays: 0,
  },
  {
    entityType: 'correlation_insight',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['connection', 'domainA', 'domainB', 'examples', 'implications'],
    ttlDays: 365,
  },
  {
    entityType: 'protective_moment',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['situation', 'whatWeDidntSay', 'whyWeHeld', 'userState'],
    ttlDays: 0,
  },
  {
    entityType: 'voice_recognition',
    priority: 'always',
    conditions: { maxPerUser: 5 },
    contentFields: ['voiceCharacteristics', 'confidenceScore'],
    ttlDays: 0,
  },
]);
