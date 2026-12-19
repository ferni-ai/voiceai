/**
 * Interaction history learner updating per-hour, per-day, and per-channel receptivity scores.
 */

import { getLogger } from '../../../utils/safe-logger.js';
import type { OutreachChannel } from '../persona-voice-generator.js';
import {
  getOrInitTimingProfile,
  interactionLog,
  persistTimingProfile,
  timingProfileStore,
} from './profile-store.js';
import type { InteractionRecord, TimingProfile } from './types.js';

const log = getLogger().child({ service: 'timing-intelligence' });

function getTopHours(rateMap: Map<number, number>, count = 8): number[] {
  if (rateMap.size === 0) return [9, 10, 11, 14, 15, 16, 19, 20];
  return Array.from(rateMap.entries())
    .sort(([, a], [, b]) => b - a)
    .slice(0, count)
    .map(([hour]) => hour)
    .sort((a, b) => a - b);
}

function getTopDays(rateMap: Map<number, number>, count = 5): number[] {
  if (rateMap.size === 0) return [1, 2, 3, 4, 5];
  return Array.from(rateMap.entries())
    .sort(([, a], [, b]) => b - a)
    .slice(0, count)
    .map(([day]) => day)
    .sort((a, b) => a - b);
}

function updateChannelTiming(profile: TimingProfile, record: InteractionRecord): void {
  const channelData = profile.channelTiming[record.channel];
  const prevRate = channelData.responseRateByHour.get(record.hourOfDay) ?? 0.5;
  const nextRate = record.gotResponse ? prevRate * 0.8 + 0.2 : prevRate * 0.95;
  channelData.responseRateByHour.set(record.hourOfDay, nextRate);

  if (record.gotResponse) {
    channelData.lastSuccessfulTime = record.timestamp;
  }
  if (record.responseTimeMs !== undefined) {
    channelData.avgResponseTimeMs =
      channelData.avgResponseTimeMs * 0.9 + record.responseTimeMs * 0.1;
  }
  channelData.bestHours = getTopHours(channelData.responseRateByHour);
}

export function learnFromInteraction(
  userId: string,
  data: {
    channel: OutreachChannel;
    wasOutreach: boolean;
    gotResponse: boolean;
    responseTimeMs?: number;
    timestamp?: Date;
  },
  onFirstInit?: (uid: string) => void
): void {
  const timestamp = data.timestamp ?? new Date();
  const record: InteractionRecord = {
    timestamp,
    channel: data.channel,
    wasOutreach: data.wasOutreach,
    gotResponse: data.gotResponse,
    responseTimeMs: data.responseTimeMs,
    hourOfDay: timestamp.getHours(),
    dayOfWeek: timestamp.getDay(),
  };

  const userLog = interactionLog.get(userId) ?? [];
  userLog.push(record);
  if (userLog.length > 500) userLog.shift();
  interactionLog.set(userId, userLog);

  const profile = getOrInitTimingProfile(userId, onFirstInit);
  profile.engagementPatterns.totalInteractions++;
  if (record.gotResponse) {
    profile.engagementPatterns.totalResponses++;
    profile.engagementPatterns.lastSuccessfulContactTime = record.timestamp;
  }

  const prevHour = profile.engagementPatterns.responseRateByHour.get(record.hourOfDay) ?? 0.5;
  profile.engagementPatterns.responseRateByHour.set(
    record.hourOfDay,
    record.gotResponse ? prevHour * 0.8 + 0.2 : prevHour * 0.95
  );

  const prevDay = profile.engagementPatterns.responseRateByDay.get(record.dayOfWeek) ?? 0.5;
  profile.engagementPatterns.responseRateByDay.set(
    record.dayOfWeek,
    record.gotResponse ? prevDay * 0.8 + 0.2 : prevDay * 0.95
  );

  if (record.responseTimeMs !== undefined) {
    profile.engagementPatterns.avgResponseTimeMs =
      profile.engagementPatterns.avgResponseTimeMs * 0.9 + record.responseTimeMs * 0.1;
  }

  profile.engagementPatterns.preferredHours = getTopHours(
    profile.engagementPatterns.responseRateByHour
  );
  profile.engagementPatterns.preferredDays = getTopDays(
    profile.engagementPatterns.responseRateByDay
  );
  updateChannelTiming(profile, record);

  timingProfileStore.set(userId, profile);
  if (userLog.length % 10 === 0) {
    persistTimingProfile(userId, profile);
  }
  log.debug(
    { userId, channel: data.channel, gotResponse: data.gotResponse },
    'Recorded interaction'
  );
}
