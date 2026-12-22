import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveCallBehaviorsInput } from '../live-call-behaviors.js';
import {
  getSessionCalibrationCue,
  installSentientCalibrationRuntime,
} from '../sentient-calibration-runtime.js';

const mockGuest = vi.hoisted(() => ({ groupGuest: false, voiceprintNonOwner: false }));
vi.mock('../../group-conversation/group-hearing.js', () => ({
  hasActiveGroupGuest: () => mockGuest.groupGuest,
}));
vi.mock('../room-voiceprint-tracker.js', () => ({
  isVoiceprintNonOwnerActive: () => mockGuest.voiceprintNonOwner,
}));

const NOW = Date.parse('2026-12-22T12:00:00.000Z');
const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

function makeInput(sessionId: string, userId: string | undefined = 'uid_12345') {
  const cleanupFunctions: Array<() => void> = [];
  const fakeSession = {} as unknown as LiveCallBehaviorsInput['session'];
  const input: LiveCallBehaviorsInput = {
    session: fakeSession,
    sessionWithEvents: {},
    sessionEventHandlers: [],
    cleanupFunctions,
    sessionId,
    userId,
  };
  return { input, cleanupFunctions };
}

const baseSnapshot = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  evaluatedAt: '2026-12-22T06:00:00.000Z',
  overall: { sampleCount: 8, overconfidenceClamped: false },
  agencyGuardrail: { autonomyGuardrailActive: false, maxDirectiveness: 0.75 },
  styleArmWeights: {
    socratic_question: 0.2,
    warm_reflection: 0.2,
    micro_step: 0.34,
    direct_challenge: 0.14,
    intentional_silence: 0.12,
  },
  ...overrides,
});

afterEach(() => {
  mockGuest.groupGuest = false;
  mockGuest.voiceprintNonOwner = false;
});

describe('sentient-calibration-runtime (SENTIENT_CALIBRATION_RUNTIME)', () => {
  it('fails closed with zero reads when off or invalid userId, and suppresses around guests', async () => {
    const readSnapshot = vi.fn();
    expect(
      installSentientCalibrationRuntime(makeInput('cal-off').input, {}, { readSnapshot })
    ).toBeNull();
    expect(
      installSentientCalibrationRuntime(
        makeInput('cal-email', 'user@example.com').input,
        { SENTIENT_CALIBRATION_RUNTIME: 'on' },
        { readSnapshot }
      )
    ).toBeNull();
    expect(readSnapshot).not.toHaveBeenCalled();

    const { input, cleanupFunctions } = makeInput('cal-arm');
    expect(
      installSentientCalibrationRuntime(
        input,
        { SENTIENT_CALIBRATION_RUNTIME: 'on' },
        { readSnapshot: async () => baseSnapshot(), nowMs: () => NOW }
      )
    ).not.toBeNull();
    await flush();
    expect(getSessionCalibrationCue('cal-arm')).toContain('one small, concrete next step');
    mockGuest.groupGuest = true;
    expect(getSessionCalibrationCue('cal-arm')).toBeNull();
    mockGuest.groupGuest = false;
    mockGuest.voiceprintNonOwner = true;
    expect(getSessionCalibrationCue('cal-arm')).toBeNull();
    mockGuest.voiceprintNonOwner = false;
    for (const fn of cleanupFunctions) fn();
    expect(getSessionCalibrationCue('cal-arm')).toBeNull();
  });

  it('activates autonomy guardrail + epistemic humility and suppresses direct_challenge when capped', async () => {
    const { input, cleanupFunctions } = makeInput('cal-guard');
    installSentientCalibrationRuntime(
      input,
      { SENTIENT_CALIBRATION_RUNTIME: 'on' },
      {
        readSnapshot: async () =>
          baseSnapshot({
            overall: { sampleCount: 6, overconfidenceClamped: true },
            agencyGuardrail: { autonomyGuardrailActive: true, maxDirectiveness: 0.35 },
            styleArmWeights: {
              socratic_question: 0.22,
              warm_reflection: 0.18,
              micro_step: 0.12,
              direct_challenge: 0.38,
              intentional_silence: 0.1,
            },
          }),
        nowMs: () => NOW,
      }
    );
    await flush();
    const cue = getSessionCalibrationCue('cal-guard');
    expect(cue).toContain('Autonomy guardrail active');
    expect(cue).toContain('Epistemic humility');
    expect(cue).not.toContain('pushback');
    for (const fn of cleanupFunctions) fn();
  });

  it('ignores stale snapshots, insufficient samples, and reader errors/timeouts safely', async () => {
    const cases = [
      {
        id: 'cal-stale',
        snap: () => Promise.resolve(baseSnapshot({ evaluatedAt: '2026-11-01T00:00:00.000Z' })),
      },
      {
        id: 'cal-low',
        snap: () =>
          Promise.resolve(
            baseSnapshot({ overall: { sampleCount: 2, overconfidenceClamped: true } })
          ),
      },
      { id: 'cal-err', snap: () => Promise.reject(new Error('firestore down')) },
      {
        id: 'cal-timeout',
        snap: () =>
          new Promise(() => {
            /* unresolved */
          }),
        timeoutMs: 10,
      },
    ];
    const cleanups: Array<() => void> = [];
    for (const c of cases) {
      const { input, cleanupFunctions } = makeInput(c.id);
      installSentientCalibrationRuntime(
        input,
        { SENTIENT_CALIBRATION_RUNTIME: 'on' },
        { readSnapshot: c.snap, nowMs: () => NOW, timeoutMs: c.timeoutMs }
      );
      cleanups.push(...cleanupFunctions);
    }
    await flush();
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 25);
    });
    for (const c of cases) expect(getSessionCalibrationCue(c.id)).toBeNull();
    for (const fn of cleanups) fn();
  });
});
