/**
 * The turn-taking and reply-timing flags a cohort may set (latency-cohort-flags.ts) reach
 * their real readers for one caller, after applyCallerFlags, with the modes they take. The
 * next caller, in no cohort, gets the agent's own (off) again, and a value a flag doesn't take
 * is dropped. The latency arm accepts the same names and values. Neither may turn the opening
 * "Mm" on while the agent's crisis hold on it (CRISIS_NO_OPENING_SOUND) is off.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  earlyOpeningWaitMs,
  turnOpeningSoundEnabled,
} from '../../../agents/integrations/turn-opening-sound.js';
import { askWhenUnclearEnabled } from '../../../agents/personas/unclear-turn.js';
import { repairModeEnabled } from '../../../agents/personas/repair-check.js';
import { toolAckClipOn } from '../../../agents/personas/tool-ack-clip-lines.js';
import { turnDetectorMode } from '../../../agents/shared/turn-patience.js';
import { livekitEotV11On } from '../../../speech/turn-taking/multimodal-eot.js';
import {
  applyCallerFlags,
  COHORT_FLAGS,
  forgetAgentValues,
  type Cohort,
  type CohortStore,
} from '../cohort-flags.js';
import { forgetLatencyArms } from '../latency-arm.js';
import { LATENCY_COHORT_FLAGS } from '../latency-cohort-flags.js';

const IN_COHORT = 'uid-latency-cohort-fixture';
const NOT_IN_IT = 'uid-no-cohort-fixture';

const storeWith = (flags: Record<string, string>): CohortStore => {
  const cohort: Cohort = { id: 'nightly-arm', enabled: true, flags };
  return {
    cohortsFor: async (u) => (u === IN_COHORT ? [cohort] : []),
    overridesFor: async () => ({}),
    sampledCohorts: async () => [],
  };
};

afterEach(() => {
  vi.unstubAllEnvs();
  forgetAgentValues();
  forgetLatencyArms();
});

describe('latency cohort flags', () => {
  it('are all in COHORT_FLAGS', () => {
    expect(COHORT_FLAGS).toEqual(expect.arrayContaining([...LATENCY_COHORT_FLAGS]));
  });

  it('reach each reader for the caller whose cohort set them, and no one else', async () => {
    vi.stubEnv('COHORT_FLAGS', 'on');
    vi.stubEnv('CRISIS_NO_OPENING_SOUND', 'on');
    for (const flag of LATENCY_COHORT_FLAGS) vi.stubEnv(flag, '');
    const store = storeWith({
      TURN_DETECTOR: 'cloud',
      LIVEKIT_EOT_V1_1: 'on',
      TURN_OPENING_SOUND: 'early',
      TOOL_ACK_CLIP: 'on',
      REPAIR_MODE: 'on',
      ASK_WHEN_UNCLEAR: 'on',
    });

    await applyCallerFlags(IN_COHORT, { store });
    expect(turnDetectorMode()).toBe('cloud');
    expect(livekitEotV11On()).toBe(true);
    expect(turnOpeningSoundEnabled()).toBe(true);
    expect(earlyOpeningWaitMs()).not.toBeNull();
    expect(toolAckClipOn()).toBe(true);
    expect(repairModeEnabled()).toBe(true);
    expect(askWhenUnclearEnabled()).toBe(true);

    await applyCallerFlags(NOT_IN_IT, { store });
    expect(turnDetectorMode()).toBe('off');
    expect(livekitEotV11On()).toBe(false);
    expect(turnOpeningSoundEnabled()).toBe(false);
    expect(toolAckClipOn()).toBe(false);
    expect(repairModeEnabled()).toBe(false);
    expect(askWhenUnclearEnabled()).toBe(false);
  });

  it('drops a value the flag does not take', async () => {
    vi.stubEnv('COHORT_FLAGS', 'on');
    vi.stubEnv('TURN_DETECTOR', '');
    vi.stubEnv('TURN_OPENING_SOUND', '');
    vi.stubEnv('REPAIR_MODE', '');
    await applyCallerFlags(IN_COHORT, {
      store: storeWith({ TURN_DETECTOR: 'on', TURN_OPENING_SOUND: 'cloud', REPAIR_MODE: 'on' }),
    });
    expect(repairModeEnabled()).toBe(true); // the cohort applied; only the bad values dropped
    expect(turnDetectorMode()).toBe('off');
    expect(turnOpeningSoundEnabled()).toBe(false);
  });

  it('can be the latency arm treatment', async () => {
    vi.stubEnv('COHORT_FLAGS', 'on');
    vi.stubEnv('CRISIS_NO_OPENING_SOUND', 'on');
    vi.stubEnv('TURN_DETECTOR', '');
    vi.stubEnv('TURN_OPENING_SOUND', '');
    vi.stubEnv('LATENCY_ARM_PERCENT', '100');
    vi.stubEnv('LATENCY_ARM_FLAGS', 'TURN_DETECTOR=local TURN_OPENING_SOUND=early');
    await applyCallerFlags(NOT_IN_IT, { store: storeWith({}), sessionId: 'session-arm-fixture' });
    expect(turnDetectorMode()).toBe('local');
    expect(earlyOpeningWaitMs()).not.toBeNull();
  });

  it('never turns the opener on while the crisis hold on it is off, by cohort or by arm', async () => {
    vi.stubEnv('COHORT_FLAGS', 'on');
    vi.stubEnv('CRISIS_NO_OPENING_SOUND', 'off');
    vi.stubEnv('TURN_OPENING_SOUND', '');
    vi.stubEnv('REPAIR_MODE', '');
    await applyCallerFlags(IN_COHORT, {
      store: storeWith({ TURN_OPENING_SOUND: 'early', REPAIR_MODE: 'on' }),
    });
    expect(repairModeEnabled()).toBe(true); // the rest of the cohort still applies
    expect(turnOpeningSoundEnabled()).toBe(false);
    expect(earlyOpeningWaitMs()).toBeNull();

    vi.stubEnv('LATENCY_ARM_PERCENT', '100');
    vi.stubEnv('LATENCY_ARM_FLAGS', 'TURN_DETECTOR=local TURN_OPENING_SOUND=on');
    await applyCallerFlags(NOT_IN_IT, { store: storeWith({}), sessionId: 'session-arm-hold-off' });
    expect(turnDetectorMode()).toBe('local');
    expect(turnOpeningSoundEnabled()).toBe(false);
  });
});
