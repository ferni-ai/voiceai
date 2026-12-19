/**
 * Timing Intelligence Service — learns user outreach receptivity patterns,
 * respects quiet hours/life events/calendars, and selects optimal send times.
 *
 * Decomposed into cohesive modules under `./timing-intelligence/`:
 * - `types.ts`: shared timing profile, rule, and decision contracts
 * - `timezone-utils.ts`: Intl timezone local-hour, day, quiet-hour, and period checks
 * - `profile-store.ts`: in-memory cache, Firestore persistence, and preference mutators
 * - `interaction-learner.ts`: exponential smoothing interaction learner
 * - `time-scorer.ts`: candidate generation, blocking rules, and receptivity scoring
 */

import { getProfileStore } from '../../memory/profile-store.js';
import { getLogger } from '../../utils/safe-logger.js';
import type { OutreachPriority } from './decision-engine.js';
import type { OutreachChannel } from './persona-voice-generator.js';
import { learnFromInteraction } from './timing-intelligence/interaction-learner.js';
import {
  applySleepPattern,
  applyTimingPreferences,
  applyWorkSchedule,
  deleteUserTimingData,
  getOrInitTimingProfile,
  pushBusyPeriod,
  pushNeverDuringRule,
  pushRecurringEvent,
  timingProfileStore,
} from './timing-intelligence/profile-store.js';
import { computeOptimalTime, evaluateTimeForOutreach } from './timing-intelligence/time-scorer.js';
import type {
  BusyPeriod,
  NeverDuringRule,
  RecurringEvent,
  SleepPattern,
  TimingContext,
  TimingDecision,
  TimingProfile,
  WorkSchedule,
} from './timing-intelligence/types.js';

export type * from './timing-intelligence/types.js';

const log = getLogger().child({ service: 'timing-intelligence' });

async function loadTimezoneFromUserProfile(userId: string): Promise<void> {
  try {
    const store = await getProfileStore();
    const userProfile = await store.getProfile(userId);
    const tz = userProfile?.contactInfo?.timezone;
    if (tz !== undefined && tz !== '') {
      const timingProfile = timingProfileStore.get(userId);
      if (timingProfile !== undefined) {
        timingProfile.preferences.timezone = tz;
        timingProfileStore.set(userId, timingProfile);
        log.debug({ userId, timezone: tz }, 'Loaded timezone from user profile');
      }
    }
  } catch (error) {
    log.debug({ userId, error }, 'Could not load timezone from user profile');
  }
}

function triggerTimezoneSync(userId: string): void {
  void loadTimezoneFromUserProfile(userId);
}

export function getTimingProfile(userId: string): TimingProfile {
  return getOrInitTimingProfile(userId, triggerTimezoneSync);
}

export function updateTimingPreferences(
  userId: string,
  preferences: Partial<TimingProfile['preferences']>
): void {
  applyTimingPreferences(userId, preferences, triggerTimezoneSync);
}

export function addNeverDuringRule(userId: string, rule: NeverDuringRule): void {
  pushNeverDuringRule(userId, rule, triggerTimezoneSync);
}

export function addBusyPeriod(userId: string, period: BusyPeriod): void {
  pushBusyPeriod(userId, period, triggerTimezoneSync);
}

export function addRecurringEvent(userId: string, event: RecurringEvent): void {
  pushRecurringEvent(userId, event, triggerTimezoneSync);
}

export function setWorkSchedule(userId: string, schedule: WorkSchedule): void {
  applyWorkSchedule(userId, schedule, triggerTimezoneSync);
}

export function setSleepPattern(userId: string, pattern: SleepPattern): void {
  applySleepPattern(userId, pattern, triggerTimezoneSync);
}

export function recordInteraction(
  userId: string,
  data: {
    channel: OutreachChannel;
    wasOutreach: boolean;
    gotResponse: boolean;
    responseTimeMs?: number;
    timestamp?: Date;
  }
): void {
  learnFromInteraction(userId, data, triggerTimezoneSync);
}

export function calculateOptimalTime(userId: string, context: TimingContext): TimingDecision {
  return computeOptimalTime(getTimingProfile(userId), context);
}

export function isGoodTimeForOutreach(
  userId: string,
  time: Date,
  context: TimingContext
): { isGood: boolean; score: number; reason: string } {
  return evaluateTimeForOutreach(getTimingProfile(userId), time, context);
}

/**
 * Checks the user's live calendar before sending outreach.
 */
export async function checkCalendarBeforeOutreach(
  userId: string,
  priority: OutreachPriority
): Promise<{
  canSend: boolean;
  reason?: string;
  busyUntil?: Date;
  suggestedRetry?: Date;
}> {
  try {
    const { isUserBusy, getCalendarBusyProfile } =
      await import('../scheduling/calendar-busy-detection.js');

    const busyCheck = await isUserBusy(userId);
    if (!busyCheck.isBusy) return { canSend: true };

    if (priority === 'urgent') {
      log.debug({ userId }, '📅 User is busy but priority is urgent - allowing');
      return { canSend: true, reason: 'Urgent message overrides calendar' };
    }

    if (priority === 'high' && busyCheck.busyUntil !== undefined) {
      const busyMinutesRemaining = (busyCheck.busyUntil.getTime() - Date.now()) / 60000;
      if (busyMinutesRemaining < 15) {
        return {
          canSend: false,
          reason: `In meeting (ending in ${Math.round(busyMinutesRemaining)} min)`,
          busyUntil: busyCheck.busyUntil,
          suggestedRetry: busyCheck.busyUntil,
        };
      }
    }

    const profile = await getCalendarBusyProfile(userId);
    const suggestedRetry = profile.nextFreeWindow?.start ?? busyCheck.busyUntil;
    log.info(
      { userId, reason: busyCheck.reason, busyUntil: busyCheck.busyUntil, suggestedRetry },
      '📅 Outreach delayed - user is busy'
    );
    return {
      canSend: false,
      reason: busyCheck.reason ?? 'User is busy (calendar)',
      busyUntil: busyCheck.busyUntil,
      suggestedRetry,
    };
  } catch (error) {
    log.warn({ error, userId }, '📅 Calendar check failed - allowing outreach');
    return { canSend: true, reason: 'Calendar check unavailable' };
  }
}

/**
 * Enhanced optimal time calculation with live calendar awareness.
 */
export async function calculateOptimalTimeWithCalendar(
  userId: string,
  context: TimingContext
): Promise<TimingDecision & { calendarAware: boolean }> {
  const decision = calculateOptimalTime(userId, context);
  if (decision.shouldSendNow) {
    const calendarCheck = await checkCalendarBeforeOutreach(userId, context.trigger.priority);
    if (!calendarCheck.canSend && calendarCheck.suggestedRetry !== undefined) {
      return {
        ...decision,
        shouldSendNow: false,
        optimalTime: calendarCheck.suggestedRetry,
        reasoning: `${decision.reasoning}. Delayed: ${calendarCheck.reason ?? 'busy'}`,
        calendarAware: true,
      };
    }
  }
  return { ...decision, calendarAware: true };
}

export function clearUserTimingData(userId: string): void {
  deleteUserTimingData(userId);
}

export default {
  getTimingProfile,
  updateTimingPreferences,
  addNeverDuringRule,
  addBusyPeriod,
  addRecurringEvent,
  setWorkSchedule,
  setSleepPattern,
  recordInteraction,
  calculateOptimalTime,
  calculateOptimalTimeWithCalendar,
  checkCalendarBeforeOutreach,
  isGoodTimeForOutreach,
  clearUserTimingData,
};
