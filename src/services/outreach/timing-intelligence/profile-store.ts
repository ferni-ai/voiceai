/**
 * In-memory timing profile store, Firestore persistence adapters, and preference mutators.
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { loadOutreachProfile, saveOutreachProfile } from '../firestore-persistence.js';
import type {
  BusyPeriod,
  InteractionRecord,
  NeverDuringRule,
  RecurringEvent,
  SleepPattern,
  TimingProfile,
  WorkSchedule,
} from './types.js';

const log = getLogger().child({ service: 'timing-intelligence' });

export const timingProfileStore = new Map<string, TimingProfile>();
export const interactionLog = new Map<string, InteractionRecord[]>();

function createDefaultTimingProfile(userId: string): TimingProfile {
  return {
    userId,
    engagementPatterns: {
      preferredHours: [9, 10, 11, 14, 15, 16, 19, 20],
      preferredDays: [1, 2, 3, 4, 5],
      responseRateByHour: new Map(),
      responseRateByDay: new Map(),
      avgResponseTimeMs: 60 * 60 * 1000,
      totalInteractions: 0,
      totalResponses: 0,
    },
    preferences: {
      quietHoursStart: '22:00',
      quietHoursEnd: '07:00',
      timezone: 'America/New_York',
      neverDuring: [],
      bestTimeFor: {},
    },
    lifeContext: {
      busyPeriods: [],
      recurringEvents: [],
    },
    channelTiming: {
      call: {
        bestHours: [10, 11, 14, 15, 19],
        responseRateByHour: new Map(),
        avgResponseTimeMs: 0,
      },
      sms: {
        bestHours: [9, 10, 11, 12, 14, 15, 16, 17, 19, 20],
        responseRateByHour: new Map(),
        avgResponseTimeMs: 30 * 60 * 1000,
      },
      email: {
        bestHours: [8, 9, 10, 11, 14, 15, 16],
        responseRateByHour: new Map(),
        avgResponseTimeMs: 4 * 60 * 60 * 1000,
      },
      push: {
        bestHours: [9, 10, 11, 12, 14, 15, 16, 17, 19, 20],
        responseRateByHour: new Map(),
        avgResponseTimeMs: 10 * 60 * 1000,
      },
      voice_message: {
        bestHours: [10, 11, 14, 15, 19],
        responseRateByHour: new Map(),
        avgResponseTimeMs: 2 * 60 * 60 * 1000,
      },
    },
  };
}

function toNumericMap(raw: unknown): Map<number, number> {
  if (raw instanceof Map) {
    const out = new Map<number, number>();
    for (const [k, v] of raw.entries()) {
      if (typeof k === 'number' && typeof v === 'number') out.set(k, v);
    }
    return out;
  }
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    const out = new Map<number, number>();
    for (const [k, v] of Object.entries(raw)) {
      const parsedKey = Number.parseInt(k, 10);
      if (!Number.isNaN(parsedKey) && typeof v === 'number') out.set(parsedKey, v);
    }
    return out;
  }
  return new Map();
}

function deserializeTimingProfile(data: Partial<TimingProfile>): Partial<TimingProfile> {
  if (data.engagementPatterns === undefined) return data;
  return {
    ...data,
    engagementPatterns: {
      ...data.engagementPatterns,
      responseRateByHour: toNumericMap(data.engagementPatterns.responseRateByHour),
      responseRateByDay: toNumericMap(data.engagementPatterns.responseRateByDay),
    },
  };
}

async function loadTimingProfileFromFirestore(userId: string): Promise<void> {
  try {
    const outreachProfile = await loadOutreachProfile(userId);
    if (outreachProfile?.timing !== undefined) {
      const existing = timingProfileStore.get(userId);
      if (existing !== undefined) {
        const merged = { ...existing, ...deserializeTimingProfile(outreachProfile.timing) };
        timingProfileStore.set(userId, merged);
        log.debug({ userId }, 'Loaded timing profile from Firestore');
      }
    }
  } catch (err) {
    log.debug({ err, userId }, 'Failed to load timing profile from Firestore');
  }
}

export function persistTimingProfile(userId: string, profile: TimingProfile): void {
  const timingPayload: Record<string, unknown> = {
    ...profile,
    engagementPatterns: {
      ...profile.engagementPatterns,
      responseRateByHour: Object.fromEntries(profile.engagementPatterns.responseRateByHour),
      responseRateByDay: Object.fromEntries(profile.engagementPatterns.responseRateByDay),
    },
  };
  saveOutreachProfile(userId, { timing: timingPayload }).catch((err: unknown) => {
    log.debug({ err, userId }, 'Failed to persist timing profile (non-fatal)');
  });
}

export function getOrInitTimingProfile(
  userId: string,
  onFirstInit?: (uid: string) => void
): TimingProfile {
  let profile = timingProfileStore.get(userId);
  if (profile === undefined) {
    profile = createDefaultTimingProfile(userId);
    timingProfileStore.set(userId, profile);
    void loadTimingProfileFromFirestore(userId);
    onFirstInit?.(userId);
  }
  return profile;
}

export function applyTimingPreferences(
  userId: string,
  preferences: Partial<TimingProfile['preferences']>,
  onFirstInit?: (uid: string) => void
): void {
  const profile = getOrInitTimingProfile(userId, onFirstInit);
  profile.preferences = { ...profile.preferences, ...preferences };
  timingProfileStore.set(userId, profile);
  persistTimingProfile(userId, profile);
  log.debug({ userId, preferences }, 'Timing preferences updated');
}

export function pushNeverDuringRule(
  userId: string,
  rule: NeverDuringRule,
  onFirstInit?: (uid: string) => void
): void {
  const profile = getOrInitTimingProfile(userId, onFirstInit);
  profile.preferences.neverDuring.push(rule);
  timingProfileStore.set(userId, profile);
  persistTimingProfile(userId, profile);
  log.info({ userId, rule: rule.description }, 'Added never-during rule');
}

export function pushBusyPeriod(
  userId: string,
  period: BusyPeriod,
  onFirstInit?: (uid: string) => void
): void {
  const profile = getOrInitTimingProfile(userId, onFirstInit);
  profile.lifeContext.busyPeriods.push(period);
  timingProfileStore.set(userId, profile);
  persistTimingProfile(userId, profile);
  log.info({ userId, period: period.description }, 'Added busy period');
}

export function pushRecurringEvent(
  userId: string,
  event: RecurringEvent,
  onFirstInit?: (uid: string) => void
): void {
  const profile = getOrInitTimingProfile(userId, onFirstInit);
  profile.lifeContext.recurringEvents.push(event);
  timingProfileStore.set(userId, profile);
  persistTimingProfile(userId, profile);
  log.info({ userId, event: event.description }, 'Added recurring event');
}

export function applyWorkSchedule(
  userId: string,
  schedule: WorkSchedule,
  onFirstInit?: (uid: string) => void
): void {
  const profile = getOrInitTimingProfile(userId, onFirstInit);
  profile.lifeContext.workSchedule = schedule;
  timingProfileStore.set(userId, profile);
  persistTimingProfile(userId, profile);
  log.info({ userId, schedule }, 'Work schedule updated');
}

export function applySleepPattern(
  userId: string,
  pattern: SleepPattern,
  onFirstInit?: (uid: string) => void
): void {
  const profile = getOrInitTimingProfile(userId, onFirstInit);
  profile.lifeContext.sleepPattern = pattern;
  timingProfileStore.set(userId, profile);
  persistTimingProfile(userId, profile);
  log.info({ userId, pattern }, 'Sleep pattern updated');
}

export function deleteUserTimingData(userId: string): void {
  timingProfileStore.delete(userId);
  interactionLog.delete(userId);
  log.debug({ userId }, 'Cleared timing data');
}
