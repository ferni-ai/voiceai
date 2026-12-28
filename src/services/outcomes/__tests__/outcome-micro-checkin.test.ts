import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_CHECKIN_COOLDOWN_DAYS,
  DEFAULT_MIN_TURNS_BEFORE_PROMPT,
  MICRO_CHECKIN_QUESTIONS,
  MIN_CHECKIN_COOLDOWN_DAYS,
  evaluateMicroCheckinSchedule,
  scoreMicroCheckinResponse,
  type CheckinReadinessSnapshot,
  type MicroCheckinDecision,
  type MicroCheckinQuestion,
  type MicroCheckinResponseInput,
  type MicroCheckinScheduleInput,
  type MicroCheckinSuppressReason,
  type ReceptivityLevel,
  type ScoreMicroCheckinResult,
  type ScoredMicroCheckin,
} from '../outcome-micro-checkin.js';

const logged = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: () => logged,
    getLogger: () => logged,
  };
});

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW_MS = Date.parse('2026-12-10T18:00:00.000Z');
const ENV_ON = { LIFE_OUTCOME_LEDGER: 'on' };

function makeReadiness(
  overrides: Partial<CheckinReadinessSnapshot> = {}
): CheckinReadinessSnapshot {
  const receptivity: ReceptivityLevel = 'high';
  return {
    state: 'none',
    distressed: false,
    receptivity,
    minorHeld: false,
    consented: true,
    ...overrides,
  };
}

function makeScheduleInput(
  overrides: Partial<MicroCheckinScheduleInput> = {}
): MicroCheckinScheduleInput {
  return {
    nowMs: NOW_MS,
    lastCheckinAtMs: NOW_MS - 20 * DAY_MS,
    lastCallHadCheckin: false,
    turnsInCurrentCall: 4,
    readiness: makeReadiness(),
    env: ENV_ON,
    ...overrides,
  };
}

describe('outcome-micro-checkin', () => {
  beforeEach(() => {
    logged.info.mockClear();
    logged.warn.mockClear();
    logged.error.mockClear();
    logged.debug.mockClear();
  });

  it('defines 2 lightweight voice questions and a 14-day cooldown floor', () => {
    expect(DEFAULT_CHECKIN_COOLDOWN_DAYS).toBe(14);
    expect(MIN_CHECKIN_COOLDOWN_DAYS).toBe(14);
    expect(DEFAULT_MIN_TURNS_BEFORE_PROMPT).toBe(2);
    const questions: readonly MicroCheckinQuestion[] = MICRO_CHECKIN_QUESTIONS;
    expect(questions).toHaveLength(2);
    expect(questions.map((q) => q.id)).toEqual(['wellbeing', 'social_vitality']);
  });

  it('fails closed when LIFE_OUTCOME_LEDGER flag is off', () => {
    const decision: MicroCheckinDecision = evaluateMicroCheckinSchedule(
      makeScheduleInput({ env: { LIFE_OUTCOME_LEDGER: 'off' } })
    );
    const expected: MicroCheckinSuppressReason = 'flag_off';
    expect(decision).toEqual({
      shouldPrompt: false,
      reason: expected,
      questions: [],
      nextEligibleAtMs: null,
    });
  });

  it('enforces minorHeld=true zero-prompt hold even when consented and calm', () => {
    const decision = evaluateMicroCheckinSchedule(
      makeScheduleInput({ readiness: makeReadiness({ minorHeld: true, consented: true }) })
    );
    expect(decision.shouldPrompt).toBe(false);
    expect(decision.reason).toBe('minor_care_hold');
    expect(decision.questions).toEqual([]);
  });

  it('blocks unconsented users fail-closed', () => {
    const decision = evaluateMicroCheckinSchedule(
      makeScheduleInput({ readiness: makeReadiness({ consented: false }) })
    );
    expect(decision.shouldPrompt).toBe(false);
    expect(decision.reason).toBe('unconsented');
  });

  it('blocks when safety state is active, distress is active, or receptivity is low', () => {
    expect(
      evaluateMicroCheckinSchedule(
        makeScheduleInput({ readiness: makeReadiness({ state: 'elevated' }) })
      ).reason
    ).toBe('safety_state_active');

    expect(
      evaluateMicroCheckinSchedule(
        makeScheduleInput({ readiness: makeReadiness({ distressed: true }) })
      ).reason
    ).toBe('distress_active');

    expect(
      evaluateMicroCheckinSchedule(
        makeScheduleInput({ readiness: makeReadiness({ receptivity: 'low' }) })
      ).reason
    ).toBe('low_receptivity');
  });

  it('blocks back-to-back calls and enforces at least a 14-day cooldown floor', () => {
    expect(
      evaluateMicroCheckinSchedule(makeScheduleInput({ lastCallHadCheckin: true })).reason
    ).toBe('back_to_back_call');

    const recentAsk = NOW_MS - 10 * DAY_MS;
    const withinFloor = evaluateMicroCheckinSchedule(
      makeScheduleInput({ lastCheckinAtMs: recentAsk, cooldownDays: 3 })
    );
    expect(withinFloor).toEqual({
      shouldPrompt: false,
      reason: 'cooldown_active',
      questions: [],
      nextEligibleAtMs: recentAsk + 14 * DAY_MS,
    });
  });

  it('blocks too early in a call and on invalid timestamps', () => {
    expect(evaluateMicroCheckinSchedule(makeScheduleInput({ turnsInCurrentCall: 1 })).reason).toBe(
      'too_early_in_call'
    );

    expect(evaluateMicroCheckinSchedule(makeScheduleInput({ nowMs: Number.NaN })).reason).toBe(
      'invalid_timestamp'
    );

    expect(
      evaluateMicroCheckinSchedule(makeScheduleInput({ lastCheckinAtMs: Number.POSITIVE_INFINITY }))
        .reason
    ).toBe('invalid_timestamp');
  });

  it('schedules 2-question check-in when eligible and emits zero-PII structured logs', () => {
    const decision = evaluateMicroCheckinSchedule(
      makeScheduleInput({ lastCheckinAtMs: null, turnsInCurrentCall: 5 })
    );
    expect(decision.shouldPrompt).toBe(true);
    if (!decision.shouldPrompt) return;
    expect(decision.questions).toHaveLength(2);
    expect(decision.nextEligibleAtMs).toBe(NOW_MS + 14 * DAY_MS);
    expect(logged.info.mock.calls.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(logged.info.mock.calls);
    expect(serialized).not.toContain('Sam Rivera');
    expect(serialized).not.toContain('sam@example.com');
  });

  it('scores valid wellbeing and social vitality responses and rejects out-of-range inputs', () => {
    const goodInput: MicroCheckinResponseInput = {
      wellbeingScore: 4,
      socialVitalityScore: 5,
      priorCompositeBaseline: 3.5,
      horizonDays: 90,
      recordedAt: '2026-12-10T18:00:00.000Z',
    };
    const good: ScoreMicroCheckinResult = scoreMicroCheckinResponse(goodInput);
    expect(good.ok).toBe(true);
    if (good.ok) {
      const { scored }: { scored: ScoredMicroCheckin } = good;
      expect(scored).toEqual({
        wellbeingScore: 4,
        socialVitalityScore: 5,
        baselineValue: 3.5,
        currentValue: 4.5,
        delta: 1,
        horizonDays: 90,
        recordedAt: '2026-12-10T18:00:00.000Z',
      });
    }

    expect(
      scoreMicroCheckinResponse({
        wellbeingScore: 0,
        socialVitalityScore: 4,
        recordedAt: '2026-12-10T18:00:00.000Z',
      })
    ).toEqual({ ok: false, reason: 'invalid_score' });

    expect(
      scoreMicroCheckinResponse({
        wellbeingScore: Number.NaN,
        socialVitalityScore: 4,
        recordedAt: '2026-12-10T18:00:00.000Z',
      })
    ).toEqual({ ok: false, reason: 'invalid_score' });

    expect(
      scoreMicroCheckinResponse({
        wellbeingScore: 4,
        socialVitalityScore: 4,
        priorCompositeBaseline: 9,
        recordedAt: '2026-12-10T18:00:00.000Z',
      })
    ).toEqual({ ok: false, reason: 'invalid_baseline' });
  });
});
