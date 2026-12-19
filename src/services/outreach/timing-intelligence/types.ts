/**
 * Shared types for the Outreach Timing Intelligence service.
 */

import type { OutreachPriority } from '../decision-engine.js';
import type { OutreachChannel } from '../persona-voice-generator.js';

export type TimePeriod = 'morning' | 'afternoon' | 'evening' | 'night' | 'anytime';

export interface NeverDuringRule {
  description: string;
  startTime?: string;
  endTime?: string;
  days?: number[];
  isRecurring: boolean;
}

export interface BusyPeriod {
  id: string;
  description: string;
  startDate: Date;
  endDate: Date;
  urgentOnly: boolean;
}

export interface RecurringEvent {
  id: string;
  description: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  noOutreach: boolean;
}

export interface WorkSchedule {
  type: 'regular' | 'shift' | 'flexible' | 'unknown';
  workDays: number[];
  workStart?: string;
  workEnd?: string;
}

export interface SleepPattern {
  typicalBedtime: string;
  typicalWakeTime: string;
  isNightOwl: boolean;
  isEarlyBird: boolean;
}

export interface ChannelTimingData {
  bestHours: number[];
  responseRateByHour: Map<number, number>;
  avgResponseTimeMs: number;
  lastSuccessfulTime?: Date;
}

export interface TimingProfile {
  userId: string;
  engagementPatterns: {
    preferredHours: number[];
    preferredDays: number[];
    responseRateByHour: Map<number, number>;
    responseRateByDay: Map<number, number>;
    avgResponseTimeMs: number;
    lastSuccessfulContactTime?: Date;
    totalInteractions: number;
    totalResponses: number;
  };
  preferences: {
    quietHoursStart: string;
    quietHoursEnd: string;
    timezone: string;
    neverDuring: NeverDuringRule[];
    bestTimeFor: Partial<Record<OutreachChannel, TimePeriod>>;
    preferMornings?: boolean;
    preferEvenings?: boolean;
  };
  lifeContext: {
    busyPeriods: BusyPeriod[];
    recurringEvents: RecurringEvent[];
    workSchedule?: WorkSchedule;
    sleepPattern?: SleepPattern;
  };
  channelTiming: {
    call: ChannelTimingData;
    sms: ChannelTimingData;
    email: ChannelTimingData;
    push: ChannelTimingData;
    voice_message: ChannelTimingData;
  };
}

export interface TimingDecision {
  shouldSendNow: boolean;
  optimalTime: Date;
  confidence: number;
  reasoning: string;
  alternativeTimes: Date[];
}

export interface TimingContext {
  trigger: {
    type: string;
    priority: OutreachPriority;
  };
  channel: OutreachChannel;
  isFollowUp?: boolean;
}

export interface InteractionRecord {
  timestamp: Date;
  channel: OutreachChannel;
  wasOutreach: boolean;
  gotResponse: boolean;
  responseTimeMs?: number;
  hourOfDay: number;
  dayOfWeek: number;
}
