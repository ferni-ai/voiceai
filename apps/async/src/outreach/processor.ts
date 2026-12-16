/**
 * Outreach Trigger Processor
 *
 * Processes outreach triggers from Firestore:
 * 1. Loads trigger and user context
 * 2. Makes delivery decision
 * 3. Schedules delivery via Cloud Tasks (or immediate)
 * 4. Updates trigger status
 */

import type { Firestore } from '@google-cloud/firestore';
import { createLogger } from '../logger.js';
import type { OutreachTrigger, ProcessResult, UserContext, WorkerConfig } from '../types.js';
import { isTestUser } from '../types.js';
import { makeDeliveryDecision } from './decision-engine.js';
import {
  fulfillDeliveryIntent,
  getAllowedAsyncChannels,
  getDailyOutreachCap,
  getOutreachBlockReason,
  getQuietHoursRemainingMinutes,
} from './delivery-adapter.js';

const log = createLogger('outreach-processor');

// ============================================================================
// Context Loading
// ============================================================================

interface LoadedUserContext {
  context: UserContext;
  userData: Record<string, unknown>;
}

async function loadUserContext(db: Firestore, userId: string): Promise<LoadedUserContext> {
  try {
    const userDoc = await db.collection('bogle_users').doc(userId).get();
    const userData = (userDoc.data() || {}) as Record<string, unknown>;

    // Load recent outreach count (last 24 hours) from bogle_users/{userId}/outreach_history
    // matching src/services/outreach/unified-delivery.ts
    const oneDayAgoIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const historyQuery = db
      .collection('bogle_users')
      .doc(userId)
      .collection('outreach_history')
      .where('deliveredAt', '>=', oneDayAgoIso);

    let recentOutreachCount = 0;
    if (typeof historyQuery.count === 'function') {
      const recentOutreach = await historyQuery.count().get();
      recentOutreachCount = recentOutreach.data().count;
    } else {
      const recentSnap = await historyQuery.get();
      recentOutreachCount = recentSnap.size ?? recentSnap.docs?.length ?? 0;
    }

    const prefs = userData.outreachPreferences as Record<string, unknown> | undefined;
    const lastSessionRaw = userData.lastSessionAt as { toDate?: () => Date } | undefined;

    return {
      userData,
      context: {
        userId,
        emotionalState: (userData.emotionalState as UserContext['emotionalState']) || 'stable',
        lastSessionAt: lastSessionRaw?.toDate?.(),
        preferredTimes: prefs?.preferredTimes as UserContext['preferredTimes'],
        responseRateByChannel: (prefs?.responseRates as UserContext['responseRateByChannel']) || {},
        recentOutreachCount,
        timezone:
          (typeof prefs?.timezone === 'string' && prefs.timezone) ||
          (typeof userData.timezone === 'string' ? userData.timezone : undefined),
      },
    };
  } catch (error) {
    log.warn({ error, userId }, 'Error loading user context, using defaults');
    return {
      userData: {},
      context: {
        userId,
        emotionalState: 'stable',
        responseRateByChannel: {},
        recentOutreachCount: 0,
      },
    };
  }
}

// ============================================================================
// Trigger Processing
// ============================================================================

export async function processTrigger(
  config: WorkerConfig,
  triggerId: string
): Promise<ProcessResult> {
  const { db, dryRun } = config;

  try {
    // Load trigger
    const triggerRef = db.collection('outreach_triggers').doc(triggerId);
    const triggerDoc = await triggerRef.get();

    if (!triggerDoc.exists) {
      return {
        triggerId,
        success: false,
        error: 'Trigger not found',
      };
    }

    const triggerData = triggerDoc.data()!;
    const trigger: OutreachTrigger = {
      id: triggerId,
      userId: triggerData.userId,
      type: triggerData.trigger?.type || 'gentle_nudge',
      priority: triggerData.trigger?.priority || 'medium',
      reason: triggerData.trigger?.reason || '',
      commitment: triggerData.trigger?.commitment,
      milestone: triggerData.trigger?.milestone,
      suggestedTime: triggerData.trigger?.suggestedTime?.toDate?.(),
      createdAt: triggerData.createdAt?.toDate?.() || new Date(),
      status: triggerData.status,
    };

    // Skip test users
    if (isTestUser(trigger.userId)) {
      log.debug({ triggerId, userId: trigger.userId }, 'Skipping test user');

      if (!dryRun) {
        await triggerRef.update({
          status: 'cancelled',
          processedAt: new Date(),
          cancelReason: 'Test user filtered',
        });
      }

      return {
        triggerId,
        success: true,
        decision: {
          shouldDeliver: false,
          channel: 'none',
          delayMinutes: 0,
          reason: 'Test user filtered',
        },
      };
    }

    // Skip if already processed
    if (trigger.status !== 'pending') {
      return {
        triggerId,
        success: true,
        decision: {
          shouldDeliver: false,
          channel: 'none',
          delayMinutes: 0,
          reason: `Already ${trigger.status}`,
        },
      };
    }

    // Load user context & preferences
    const { context, userData } = await loadUserContext(db, trigger.userId);
    const now = new Date();

    // Enforce user opt-out / pause / frequency / channel / quiet-hours preferences
    const blockReason = getOutreachBlockReason(userData, now);
    let decision = blockReason
      ? {
          shouldDeliver: false,
          channel: 'none' as const,
          delayMinutes: 0,
          reason: blockReason,
        }
      : makeDeliveryDecision(trigger, context);

    if (decision.shouldDeliver && decision.channel !== 'none') {
      const dailyCap = getDailyOutreachCap(userData);
      if (context.recentOutreachCount >= dailyCap) {
        decision = {
          shouldDeliver: false,
          channel: 'none',
          delayMinutes: 0,
          reason: `Fatigue prevention: daily outreach cap (${dailyCap}) reached`,
        };
      }
    }

    if (decision.shouldDeliver && decision.channel !== 'none') {
      const allowedChannels = getAllowedAsyncChannels(userData);
      if (allowedChannels !== null) {
        if (allowedChannels.length === 0) {
          decision = {
            shouldDeliver: false,
            channel: 'none',
            delayMinutes: 0,
            reason: 'No allowed delivery channels configured',
          };
        } else if (!allowedChannels.includes(decision.channel)) {
          decision = {
            ...decision,
            channel: allowedChannels[0],
            reason: `${decision.reason} (rerouted to allowed channel ${allowedChannels[0]})`,
          };
        }
      }
    }

    if (decision.shouldDeliver && decision.channel !== 'none') {
      const quietMinutes = getQuietHoursRemainingMinutes(userData, now, { useDefault: true });
      if (quietMinutes > 0) {
        decision = {
          ...decision,
          delayMinutes: Math.max(decision.delayMinutes, quietMinutes),
          reason: `Quiet hours: delaying ${Math.max(decision.delayMinutes, quietMinutes)}m`,
        };
      } else if (decision.delayMinutes === 540) {
        // Clear decision-engine hardcoded 22-8 UTC-offset fallback delay when user is NOT in saved quiet hours
        decision = {
          ...decision,
          delayMinutes: trigger.priority === 'high' ? 0 : trigger.priority === 'medium' ? 15 : 60,
        };
      }
    }

    log.info(
      {
        triggerId,
        userId: trigger.userId,
        type: trigger.type,
        decision: decision.shouldDeliver ? decision.channel : 'skip',
        delay: decision.delayMinutes,
      },
      'Trigger processed'
    );

    const fulfillment = await fulfillDeliveryIntent(config, trigger, decision);
    return {
      triggerId,
      success: fulfillment.status !== 'failed',
      decision,
    };
  } catch (error) {
    log.error({ error, triggerId }, 'Error processing trigger');
    return {
      triggerId,
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

// ============================================================================
// Batch Processing
// ============================================================================

export async function processPendingTriggers(
  config: WorkerConfig,
  limit: number = 100
): Promise<{ processed: number; failed: number }> {
  const { db } = config;

  log.info({ limit }, 'Processing pending triggers');

  const pendingSnapshot = await db
    .collection('outreach_triggers')
    .where('status', '==', 'pending')
    .orderBy('createdAt', 'asc')
    .limit(limit)
    .get();

  let processed = 0;
  let failed = 0;

  for (const doc of pendingSnapshot.docs) {
    const result = await processTrigger(config, doc.id);
    if (result.success) {
      processed++;
    } else {
      failed++;
    }
  }

  log.info({ processed, failed }, 'Batch processing complete');
  return { processed, failed };
}
