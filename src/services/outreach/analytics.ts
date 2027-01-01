/**
 * Outreach Analytics
 *
 * Records outreach and response events in memory and reports response rates
 * by channel, trigger and persona over a period. Events can be pruned by age
 * and cleared per user.
 */

import { getLogger } from '../../utils/safe-logger.js';
import { getBetterThanHumanTelemetry } from '../analytics/better-than-human-telemetry.js';
import type { OutreachDecision, OutreachTriggerType } from './decision-engine.js';
import { isMemberIdentity } from '../identity/member-identity.js';

const log = getLogger().child({ module: 'outreach-analytics' });

// ============================================================================
// TYPES
// ============================================================================

export interface OutreachEvent {
  id: string;
  userId: string;
  triggerId: string;
  triggerType: OutreachTriggerType;
  channel: 'sms' | 'email' | 'call';
  personaId: string;
  timestamp: Date;
  decision: 'send' | 'skip' | 'defer';
  skipReason?: string;
}

export interface ResponseEvent {
  outreachId: string;
  userId: string;
  responseType: 'reply' | 'click' | 'open' | 'call_answered' | 'call_completed' | 'no_response';
  responseTime?: number; // milliseconds until response
  sentiment?: 'positive' | 'neutral' | 'negative';
  engagementScore?: number; // 0-1
  timestamp: Date;
}

export interface PeriodAnalytics {
  periodDays: number;
  totalOutreach: number;
  responseRate: number;
  byChannel: Record<string, { sent: number; responded: number; rate: number }>;
  byTrigger: Record<string, { sent: number; responded: number; rate: number }>;
  byPersona: Record<string, { sent: number; responded: number; rate: number }>;
}

// ============================================================================
// STATE
// ============================================================================

const outreachEvents = new Map<string, OutreachEvent[]>();
const responseEvents = new Map<string, ResponseEvent[]>();

function getPeriodStart(periodDays: number): Date {
  const now = Date.now();
  return new Date(now - periodDays * 24 * 60 * 60 * 1000);
}

// ============================================================================
// EVENT RECORDING
// ============================================================================

/**
 * Record an outreach event
 */
export function recordOutreachEvent(
  decision: OutreachDecision,
  channel: 'sms' | 'email' | 'call'
): string {
  const existing = (outreachEvents.get(decision.trigger.userId) || []).find(
    (e) => e.id === decision.trigger.id
  );

  if (existing) {
    existing.channel = channel;
    existing.personaId = decision.trigger.suggestedPersona || decision.persona || 'ferni';
    existing.timestamp = new Date();
    existing.decision = decision.decision;
    existing.skipReason = decision.skipReason;

    return existing.id;
  }

  const event: OutreachEvent = {
    // Critical: use decision.trigger.id so responses can be linked (webhooks use outreachId)
    id: decision.trigger.id,
    userId: decision.trigger.userId,
    triggerId: decision.trigger.id,
    triggerType: decision.trigger.type,
    channel,
    personaId: decision.trigger.suggestedPersona || decision.persona || 'ferni',
    timestamp: new Date(),
    decision: decision.decision,
    skipReason: decision.skipReason,
  };

  const { userId } = decision.trigger;
  const userEvents = outreachEvents.get(userId) || [];
  userEvents.push(event);
  outreachEvents.set(userId, userEvents);

  log.debug(
    { eventId: event.id, userId, channel, triggerType: event.triggerType },
    'Recorded outreach event'
  );

  return event.id;
}

/**
 * Record a response to outreach
 */
export function recordResponseEvent(params: {
  outreachId: string;
  userId: string;
  responseType: ResponseEvent['responseType'];
  responseTime?: number;
  sentiment?: ResponseEvent['sentiment'];
  engagementScore?: number;
}): void {
  const event: ResponseEvent = {
    outreachId: params.outreachId,
    userId: params.userId,
    responseType: params.responseType,
    responseTime: params.responseTime,
    sentiment: params.sentiment,
    engagementScore: params.engagementScore,
    timestamp: new Date(),
  };

  const userResponses = responseEvents.get(params.userId) || [];
  userResponses.push(event);
  responseEvents.set(params.userId, userResponses);

  log.debug(
    { outreachId: params.outreachId, responseType: params.responseType },
    'Recorded response event'
  );

  // Better-Than-Human telemetry (response loop), for members only
  if (isMemberIdentity(params.userId) && params.responseType !== 'no_response') {
    getBetterThanHumanTelemetry().trackOutreachResponse({
      userId: params.userId,
      outreachId: params.outreachId,
      responseType: params.responseType,
      sentiment: params.sentiment,
    });
  }
}

export function calculatePeriodAnalytics(periodDays: number): PeriodAnalytics {
  const periodStart = getPeriodStart(periodDays);

  let totalSent = 0;
  let totalResponded = 0;

  const byChannel: Record<string, { sent: number; responded: number; rate: number }> = {};
  const byTrigger: Record<string, { sent: number; responded: number; rate: number }> = {};
  const byPersona: Record<string, { sent: number; responded: number; rate: number }> = {};

  outreachEvents.forEach((events, userId) => {
    const responses = responseEvents.get(userId) || [];
    const responseMap = new Map<string, ResponseEvent>();
    responses.forEach((r) => {
      if (r.timestamp >= periodStart) {
        responseMap.set(r.outreachId, r);
      }
    });

    const sentEvents = events.filter((e) => e.decision === 'send' && e.timestamp >= periodStart);

    for (const e of sentEvents) {
      totalSent++;
      const hasResponse =
        responseMap.has(e.id) && responseMap.get(e.id)?.responseType !== 'no_response';
      if (hasResponse) totalResponded++;

      // Channel
      if (!byChannel[e.channel]) byChannel[e.channel] = { sent: 0, responded: 0, rate: 0 };
      byChannel[e.channel].sent++;
      if (hasResponse) byChannel[e.channel].responded++;

      // Trigger
      if (!byTrigger[e.triggerType]) byTrigger[e.triggerType] = { sent: 0, responded: 0, rate: 0 };
      byTrigger[e.triggerType].sent++;
      if (hasResponse) byTrigger[e.triggerType].responded++;

      // Persona
      if (!byPersona[e.personaId]) byPersona[e.personaId] = { sent: 0, responded: 0, rate: 0 };
      byPersona[e.personaId].sent++;
      if (hasResponse) byPersona[e.personaId].responded++;
    }
  });

  for (const stats of Object.values(byChannel))
    stats.rate = stats.sent > 0 ? stats.responded / stats.sent : 0;
  for (const stats of Object.values(byTrigger))
    stats.rate = stats.sent > 0 ? stats.responded / stats.sent : 0;
  for (const stats of Object.values(byPersona))
    stats.rate = stats.sent > 0 ? stats.responded / stats.sent : 0;

  return {
    periodDays,
    totalOutreach: totalSent,
    responseRate: totalSent > 0 ? totalResponded / totalSent : 0,
    byChannel,
    byTrigger,
    byPersona,
  };
}

// ============================================================================
// CLEANUP
// ============================================================================

/**
 * Prune old analytics data
 */
export function pruneOldAnalyticsData(maxAgeDays = 90): number {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - maxAgeDays);

  let pruned = 0;

  outreachEvents.forEach((events, userId) => {
    const filtered = events.filter((e) => e.timestamp >= cutoff);
    if (filtered.length !== events.length) {
      pruned += events.length - filtered.length;
      outreachEvents.set(userId, filtered);
    }
  });

  responseEvents.forEach((responses, userId) => {
    const filtered = responses.filter((r) => r.timestamp >= cutoff);
    if (filtered.length !== responses.length) {
      pruned += responses.length - filtered.length;
      responseEvents.set(userId, filtered);
    }
  });

  log.info({ pruned, maxAgeDays }, 'Pruned old analytics data');
  return pruned;
}

/**
 * Clear all analytics data for a user (GDPR)
 */
export function clearUserAnalyticsData(userId: string): void {
  outreachEvents.delete(userId);
  responseEvents.delete(userId);

  log.info({ userId }, 'Cleared user analytics data');
}

// ============================================================================
// EXPORTS
// ============================================================================

export const analytics = {
  recordOutreach: recordOutreachEvent,
  recordResponse: recordResponseEvent,
  pruneOldData: pruneOldAnalyticsData,
  clearUserData: clearUserAnalyticsData,
};

export default analytics;
