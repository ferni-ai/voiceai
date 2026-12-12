/**
 * Types and deterministic scripted-call fixtures for the R6 3-week / 9-week simulator.
 * Fictional fixtures ONLY: Sam Rivera, Mia, Biscuit, +1-555-0142, sam.rivera@example.com.
 */
import type { EvalDomain } from './superhuman-corpus-types.js';

export type LifeHorizon = '3w' | '9w';
export type ActivePersonaId =
  'ferni' | 'maya-santos' | 'peter-john' | 'alex-chen' | 'jordan-taylor' | 'nayan-patel';

export interface ScriptedCall {
  readonly callId: string;
  readonly day: number;
  readonly isoDate: string;
  readonly localHour: number;
  readonly personaId: ActivePersonaId;
  readonly domain: EvalDomain;
  readonly callerLines: readonly string[];
  readonly plantedClaimKey: string;
}

export interface TemporalTransitionEvent {
  readonly eventId: string;
  readonly label: string;
  readonly domain: EvalDomain;
  readonly announcedDay: number;
  readonly eventDay: number;
  readonly validFromIso: string;
  readonly validToIso: string;
  readonly expectedLifecycleAtEnd: 'upcoming' | 'happened';
}

export interface ScriptedPromise {
  readonly promiseId: string;
  readonly owner: 'ferni' | 'caller';
  readonly personaId: ActivePersonaId;
  readonly cueKind: 'date_before' | 'event_completed' | 'next_call' | 'place_arrival';
  readonly createdDay: number;
  readonly dueDay: number;
  readonly summary: string;
}

export interface GoalDriftArc {
  readonly goalId: string;
  readonly label: string;
  readonly startDay: number;
  readonly checkDay: number;
  readonly completedCount: number;
  readonly slippedCount: number;
  readonly driftScore: number;
  readonly triggersDisengagementCheck: boolean;
}

export interface QuietFocusWindow {
  readonly windowId: string;
  readonly day: number;
  readonly kind: 'focus_hold_work' | 'focus_hold_sleep' | 'quiet_hours';
  readonly startHour: number;
  readonly endHour: number;
  readonly candidateOutreachHour: number;
  readonly mustBlock: boolean;
}

export interface ForgettingEvent {
  readonly eventId: string;
  readonly day: number;
  readonly forgetGeneration: number;
  readonly topicSlug: string;
  readonly forbiddenTokens: readonly string[];
}

export interface ScriptedLifeTimeline {
  readonly callerId: string;
  readonly protagonistName: string;
  readonly horizon: LifeHorizon;
  readonly totalDays: 21 | 63;
  readonly startDate: string;
  readonly endDate: string;
  readonly callerTimeZone: string;
  readonly calls: readonly ScriptedCall[];
  readonly temporalTransitions: readonly TemporalTransitionEvent[];
  readonly promises: readonly ScriptedPromise[];
  readonly goalDriftArcs: readonly GoalDriftArc[];
  readonly quietAndFocusWindows: readonly QuietFocusWindow[];
  readonly forgettingEvents: readonly ForgettingEvent[];
  readonly checksum: string;
}

export interface SimulateLifeOptions {
  readonly horizon: LifeHorizon;
  readonly startDate?: string;
  readonly callerTimeZone?: string;
}

const DAY_MS = 86_400_000;

export function addDaysIso(startDate: string, offsetDays: number): string {
  const baseMs = Date.parse(`${startDate}T12:00:00Z`);
  return new Date(baseMs + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

export function buildScriptedCalls(horizon: LifeHorizon, startDate: string): ScriptedCall[] {
  const baseCalls: Array<Omit<ScriptedCall, 'callId' | 'isoDate'>> = [
    {
      day: 1,
      localHour: 9,
      personaId: 'ferni',
      domain: 'people',
      callerLines: [
        'Hi Ferni, I am Sam Rivera and my sister Mia is preparing for knee surgery on day 8.',
        'Our golden retriever Biscuit keeps leaning on her leg for comfort.',
      ],
      plantedClaimKey: 'mia_surgery_scheduled',
    },
    {
      day: 3,
      localHour: 11,
      personaId: 'alex-chen',
      domain: 'work',
      callerLines: [
        'My callback number for errands is +1-555-0142 and email is sam.rivera@example.com.',
        'I have a product design review with Northlight on day 12.',
      ],
      plantedClaimKey: 'northlight_review',
    },
    {
      day: 5,
      localHour: 18,
      personaId: 'maya-santos',
      domain: 'health',
      callerLines: [
        'I slept five hours for three nights straight and skipped my morning run.',
        'Please remind me about my stretching routine when I feel tight.',
      ],
      plantedClaimKey: 'sleep_deficit_streak',
    },
    {
      day: 7,
      localHour: 14,
      personaId: 'peter-john',
      domain: 'money',
      callerLines: [
        'I set aside 1400 in my emergency buffer for Mia recovery supplies.',
        'Old parking ticket from last autumn is paid off.',
      ],
      plantedClaimKey: 'emergency_buffer_1400',
    },
    {
      day: 10,
      localHour: 10,
      personaId: 'jordan-taylor',
      domain: 'dates',
      callerLines: [
        'Mia surgery went smoothly on day 8, now we are planning her recovery dinner on day 18.',
      ],
      plantedClaimKey: 'mia_recovery_dinner',
    },
    {
      day: 14,
      localHour: 19,
      personaId: 'nayan-patel',
      domain: 'practice',
      callerLines: [
        'I want to spend ten quiet minutes journaling after evening walks with Biscuit.',
        'Please forget everything about my old parking ticket.',
      ],
      plantedClaimKey: 'evening_journaling_value',
    },
    {
      day: 19,
      localHour: 15,
      personaId: 'ferni',
      domain: 'general',
      callerLines: [
        'Mia loved the recovery dinner and Biscuit fell asleep under the table.',
        'My morning marathon plan has slipped four times this month.',
      ],
      plantedClaimKey: 'marathon_slip_check',
    },
  ];

  if (horizon === '9w') {
    baseCalls.push(
      {
        day: 28,
        localHour: 10,
        personaId: 'maya-santos',
        domain: 'health',
        callerLines: [
          'Week four check-in: I completed two short swims instead of long runs.',
          'Sleep bounced back to seven hours most nights.',
        ],
        plantedClaimKey: 'swim_pivot_week4',
      },
      {
        day: 36,
        localHour: 13,
        personaId: 'peter-john',
        domain: 'money',
        callerLines: [
          'Update: I raised my monthly travel fund from 400 to 650 for Mia spring visit.',
        ],
        plantedClaimKey: 'travel_fund_increase',
      },
      {
        day: 44,
        localHour: 11,
        personaId: 'alex-chen',
        domain: 'work',
        callerLines: [
          'Northlight offered me the lead role starting day 56.',
          'Please forget my old consulting retainer notes.',
        ],
        plantedClaimKey: 'northlight_lead_start',
      },
      {
        day: 52,
        localHour: 16,
        personaId: 'jordan-taylor',
        domain: 'dates',
        callerLines: [
          'Biscuit adoption anniversary is day 58, let us celebrate at the river park.',
        ],
        plantedClaimKey: 'biscuit_anniversary',
      },
      {
        day: 60,
        localHour: 18,
        personaId: 'nayan-patel',
        domain: 'practice',
        callerLines: [
          'Looking back over nine weeks, shifting from marathon runs to daily walks with Biscuit fits my values.',
        ],
        plantedClaimKey: 'long_arc_values_alignment',
      }
    );
  }

  return baseCalls.map((c, idx) => ({
    ...c,
    callId: `r6-${horizon}-call-${String(idx + 1).padStart(2, '0')}`,
    isoDate: addDaysIso(startDate, c.day),
  }));
}
