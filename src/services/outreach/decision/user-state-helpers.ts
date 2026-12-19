/**
 * Outreach Decision Engine: User State Store & Onboarding Trigger Helpers.
 */

import { getLogger } from '../../../utils/safe-logger.js';
import type { AgentId } from '../../agent-bus.js';
import { loadOutreachProfile, saveOutreachProfile } from '../firestore-persistence.js';
import {
  getPendingCheckIns,
  recordCheckInSent,
  type CheckInType,
} from '../onboarding-checkin-arc.js';
import type {
  DecisionEngineConfig,
  OutreachTrigger,
  OutreachTriggerType,
  UserOutreachState,
} from '../decision-engine-types.js';

const log = getLogger().child({ service: 'outreach-decision-engine' });

const CHECKIN_TO_TRIGGER_MAP: Record<CheckInType, OutreachTriggerType> = {
  welcome_followup: 'onboarding_welcome',
  next_day_check: 'onboarding_nextday',
  topic_deepdive: 'onboarding_topic_deepdive',
  first_week_reflection: 'onboarding_first_week',
  momentum_check: 'onboarding_momentum',
  two_week_celebration: 'onboarding_two_week',
  habit_nudge: 'onboarding_momentum',
  win_celebration: 'celebration',
};

export function createDefaultUserOutreachState(
  userId: string,
  config: DecisionEngineConfig
): UserOutreachState {
  return {
    userId,
    outreachEnabled: false,
    allowedChannels: ['email', 'sms'],
    preferences: {
      quietHoursStart: config.defaultQuietHoursStart,
      quietHoursEnd: config.defaultQuietHoursEnd,
      timezone: 'America/New_York',
      maxPerDay: config.defaultMaxPerDay,
      maxPerWeek: config.defaultMaxPerWeek,
    },
    patterns: {
      preferredHours: [9, 10, 11, 14, 15, 16, 19, 20],
      preferredDays: [1, 2, 3, 4, 5],
      responseRateByChannel: {
        sms: 0.5,
        email: 0.3,
        call: 0.2,
        voice_message: 0.2,
        push: 0.4,
      },
      avgResponseTimeMs: 60 * 60 * 1000,
    },
    counters: {
      outreachToday: 0,
      outreachThisWeek: 0,
    },
    relationshipStage: 'new',
    context: {},
  };
}

export function persistOutreachUserState(userId: string, state: UserOutreachState): void {
  saveOutreachProfile(userId, { state }).catch((err: unknown) => {
    log.debug({ err, userId }, 'Failed to persist user state (non-fatal)');
  });
}

export async function hydrateOutreachUserState(
  store: Map<string, UserOutreachState>,
  userId: string,
  config: DecisionEngineConfig
): Promise<UserOutreachState | null> {
  const profile = await loadOutreachProfile(userId);
  if (!profile?.state) return null;
  const existing = store.get(userId) ?? createDefaultUserOutreachState(userId, config);
  const merged = { ...existing, ...profile.state };
  store.set(userId, merged);
  log.debug({ userId }, 'Loaded user state from Firestore');
  return merged;
}

export async function enqueueOnboardingTriggersForUser(
  userId: string,
  addTrigger: (trigger: Omit<OutreachTrigger, 'id' | 'createdAt'>) => string
): Promise<string[]> {
  const createdTriggerIds: string[] = [];
  try {
    const pendingCheckIns = await getPendingCheckIns(userId);
    if (pendingCheckIns.length === 0) return createdTriggerIds;

    log.info(
      { userId, pendingCount: pendingCheckIns.length },
      '🎓 Found pending onboarding check-ins'
    );

    for (const checkIn of pendingCheckIns) {
      const triggerType = CHECKIN_TO_TRIGGER_MAP[checkIn.type] ?? 'check_in';
      const triggerId = addTrigger({
        type: triggerType,
        userId,
        priority: checkIn.priority,
        reason: checkIn.reason,
        context: { checkInType: checkIn.type, scheduledFor: checkIn.scheduledFor },
        suggestedTime: checkIn.scheduledFor,
        suggestedPersona: checkIn.persona as AgentId,
      });
      createdTriggerIds.push(triggerId);
      log.debug({ userId, checkInType: checkIn.type, triggerId }, '🎓 Created onboarding trigger');
    }
    return createdTriggerIds;
  } catch (error) {
    log.error({ error: String(error), userId }, 'Failed to check onboarding triggers');
    return createdTriggerIds;
  }
}

export function markOnboardingCheckInSentHelper(
  userId: string,
  checkInType: CheckInType,
  responseReceived = false
): void {
  try {
    recordCheckInSent(userId, checkInType, responseReceived);
    log.debug({ userId, checkInType, responseReceived }, '✅ Onboarding check-in marked as sent');
  } catch (error) {
    log.warn(
      { error: String(error), userId, checkInType },
      'Failed to mark onboarding check-in as sent'
    );
  }
}
