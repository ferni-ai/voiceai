/**
 * Decision Engine Types
 *
 * Type definitions for the outreach decision engine.
 *
 * @module services/outreach/decision-engine-types
 */

import type { AgentId } from '../agent-bus.js';
import type { OutreachChannel, RelationshipStage } from './persona-voice-generator.js';

// ============================================================================
// TRIGGER TYPES
// ============================================================================

import type { OutreachTriggerType, OutreachPriority } from '../../types/outreach-kernel.js';
export type { OutreachTriggerType, OutreachPriority };

// ============================================================================
// TRIGGER AND DECISION INTERFACES
// ============================================================================

export interface OutreachTrigger {
  id: string;
  type: OutreachTriggerType;
  userId: string;
  priority: OutreachPriority;

  // What triggered this
  reason: string;
  context?: Record<string, unknown>;

  // Optional specifics
  commitment?: string;
  milestone?: string;
  goal?: string;
  event?: string;

  // Timing preferences
  suggestedTime?: Date;
  expiresAt?: Date;

  // Who should handle this
  suggestedPersona?: AgentId;
  lastPersona?: AgentId;
  wasRecentConversation?: boolean;

  // Created
  createdAt: Date;
}

export interface OutreachDecision {
  trigger: OutreachTrigger;
  decision: 'send' | 'skip' | 'defer';
  skipReason?: string;
  deferUntil?: Date;
  decidedAt: Date; // When this decision was made

  // If sending
  persona?: AgentId;
  channel?: OutreachChannel;
  scheduledFor?: Date;
  generatedMessage?: import('./persona-voice-generator.js').GeneratedOutreach;
}

// ============================================================================
// STATE INTERFACES
// ============================================================================

export interface UserOutreachState {
  userId: string;

  // Permissions
  outreachEnabled: boolean;
  allowedChannels: OutreachChannel[];

  // Preferences
  preferences: {
    quietHoursStart: string; // "22:00"
    quietHoursEnd: string; // "08:00"
    timezone: string;
    maxPerDay: number;
    maxPerWeek: number;
    preferredChannel?: OutreachChannel;
    neverDuring?: string[]; // ["morning meditation", "family dinner"]
  };

  // Learned patterns
  patterns: {
    preferredHours: number[];
    preferredDays: number[];
    responseRateByChannel: Record<OutreachChannel, number>;
    avgResponseTimeMs: number;
  };

  // Current state
  counters: {
    outreachToday: number;
    outreachThisWeek: number;
    lastOutreachDate?: Date;
  };

  // Relationship
  relationshipStage: RelationshipStage;
  lastPersona?: AgentId;
  lastConversationDate?: Date;

  // Life context (aggregated)
  context: {
    emotionalState?: string;
    recentTopics?: string[];
    recentWins?: string[];
    currentStruggles?: string[];
    upcomingEvents?: Array<{ date: Date; description: string }>;
    interests?: string[];
  };
}

// ============================================================================
// CONFIGURATION INTERFACES
// ============================================================================

export interface DecisionEngineConfig {
  // Timing
  checkIntervalMs: number;
  defaultQuietHoursStart: string;
  defaultQuietHoursEnd: string;

  // Rate limits
  defaultMaxPerDay: number;
  defaultMaxPerWeek: number;

  // Relationship-based permissions
  relationshipPermissions: {
    new: { allowedChannels: OutreachChannel[]; maxPerWeek: number };
    building: { allowedChannels: OutreachChannel[]; maxPerWeek: number };
    established: { allowedChannels: OutreachChannel[]; maxPerWeek: number };
    deep: { allowedChannels: OutreachChannel[]; maxPerWeek: number };
  };

  // Priority windows (how quickly to send based on priority)
  priorityWindows: {
    urgent: number; // ms to send within
    high: number;
    medium: number;
    low: number;
  };
}
