/**
 * LATENCY_ARM_FLAGS: the latency A/B's treatment is a secret, not code. Driven through
 * applyCallerFlags, as identifyUser calls it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const warn = vi.hoisted(() => vi.fn());
vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), warn, debug: vi.fn(), error: vi.fn() }),
}));

import { applyCallerFlags, forgetAgentValues } from '../cohort-flags.js';
import { forgetLatencyArms, latencyArmFor } from '../latency-arm.js';

afterEach(() => {
  warn.mockClear();
  forgetAgentValues();
  forgetLatencyArms();
});

describe('LATENCY_ARM_FLAGS', () => {
  it('unset, blank or off: the treatment is PREEMPT_STABLE_CONTEXT=on, as before', async () => {
    for (const LATENCY_ARM_FLAGS of [undefined, '', '   ', 'off', 'default']) {
      const env: NodeJS.ProcessEnv = { LATENCY_ARM_PERCENT: '100', LATENCY_ARM_FLAGS };
      expect(await applyCallerFlags(undefined, { env, sessionId: 'session-RM_d-1' })).toEqual([
        'PREEMPT_STABLE_CONTEXT',
      ]);
      expect(env.PREEMPT_STABLE_CONTEXT).toBe('on');
      forgetAgentValues();
    }
  });

  it('sets its own flags on a treatment call, a mode included', async () => {
    const env: NodeJS.ProcessEnv = {
      LATENCY_ARM_PERCENT: '100',
      LATENCY_ARM_FLAGS: 'PREEMPT_STABLE_CONTEXT=defer CANDOR=on',
    };
    const applied = await applyCallerFlags('phone:+15550100', { env, sessionId: 'session-RM_t-1' });
    expect(applied.sort()).toEqual(['CANDOR', 'PREEMPT_STABLE_CONTEXT']);
    expect(env).toMatchObject({ PREEMPT_STABLE_CONTEXT: 'defer', CANDOR: 'on' });
    expect(latencyArmFor('session-RM_t-1')).toBe('treatment');
  });

  it('leaves out a flag no caller may set, a value the flag never takes, and a malformed word', async () => {
    const env: NodeJS.ProcessEnv = {
      LATENCY_ARM_PERCENT: '100',
      LATENCY_ARM_FLAGS: 'GEMINI_MODEL=pro PREEMPT_STABLE_CONTEXT=maybe candor=on CANDOR=on',
    };
    expect(await applyCallerFlags(undefined, { env, sessionId: 'session-RM_b-1' })).toEqual([
      'CANDOR',
    ]);
    expect(env.GEMINI_MODEL).toBeUndefined();
    expect(env.PREEMPT_STABLE_CONTEXT).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('with no flag left, there is no arm at all', async () => {
    const env: NodeJS.ProcessEnv = {
      LATENCY_ARM_PERCENT: '100',
      LATENCY_ARM_FLAGS: 'GEMINI_MODEL=pro',
    };
    expect(await applyCallerFlags(undefined, { env, sessionId: 'session-RM_n-1' })).toEqual([]);
    expect(latencyArmFor('session-RM_n-1')).toBeNull();
  });

  it('parses space-separated words, tabs and newlines too', async () => {
    const env: NodeJS.ProcessEnv = {
      LATENCY_ARM_PERCENT: '100',
      LATENCY_ARM_FLAGS: ' CANDOR=on\tPREEMPT_STABLE_CONTEXT=defer\n',
    };
    const applied = await applyCallerFlags(undefined, { env, sessionId: 'session-RM_w-1' });
    expect(applied.sort()).toEqual(['CANDOR', 'PREEMPT_STABLE_CONTEXT']);
    expect(env).toMatchObject({ PREEMPT_STABLE_CONTEXT: 'defer', CANDOR: 'on' });
  });
});
