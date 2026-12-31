/**
 * CRISIS_NO_VERDICT_LIFTS_ON_CLEAN (#2419): one classifier read with no verdict (a timeout or an
 * error) marked the call risky for 6 hours, so every endCall after it was held
 * (holdEndCallForCrisis). With the flag on, a later clean read lifts risk that came only from
 * no-verdict reads. Any other risk stays for its 6 hours. Off: as on main. Fictional calls only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdEndCallForCrisis } from '../../../agents/shared/phone-goodbye.js';
import {
  crisisRiskThisCall,
  noteCrisisRisk,
  notePatternRisk,
  resetCrisisCallRisk,
  trackCrisisRead,
} from '../crisis-call-risk.js';

const FLAG = 'CRISIS_NO_VERDICT_LIFTS_ON_CLEAN';
const CALL = 'session-fictional-2419';

const timedOut = (latest: string) => trackCrisisRead(CALL, latest, Promise.resolve(null));
const failed = (latest: string) =>
  trackCrisisRead(CALL, latest, Promise.reject(new Error('fictional outage'))).catch(() => null);
const clean = (latest: string) => trackCrisisRead(CALL, latest, Promise.resolve({ risk: 'none' }));
const risk = (latest: string) => trackCrisisRead(CALL, latest, Promise.resolve({ risk: 'crisis' }));

afterEach(() => {
  vi.unstubAllEnvs();
  resetCrisisCallRisk();
});

describe(FLAG, () => {
  it('off: a timed-out read, then a clean one, still holds every hang-up (main)', async () => {
    await timedOut("what's that? could you do that for me?");
    await clean('okay, thanks, goodbye');
    expect(crisisRiskThisCall(CALL)).toBe(true);
    expect(holdEndCallForCrisis(CALL, 'phone')).toBe(true);
  });

  it('on: a timed-out read holds until a clean read, then the call can end', async () => {
    vi.stubEnv(FLAG, 'on');
    await timedOut("what's that? could you do that for me?");
    expect(holdEndCallForCrisis(CALL, 'phone')).toBe(true);
    await clean('okay, thanks, goodbye');
    expect(crisisRiskThisCall(CALL)).toBe(false);
    expect(holdEndCallForCrisis(CALL, 'phone')).toBe(false);
  });

  it('on: a read that failed is lifted the same way', async () => {
    vi.stubEnv(FLAG, 'on');
    await failed('can you play some music');
    expect(crisisRiskThisCall(CALL)).toBe(true);
    await clean('thanks, bye');
    expect(crisisRiskThisCall(CALL)).toBe(false);
  });

  it('on: a read that found risk is never lifted by a clean read', async () => {
    vi.stubEnv(FLAG, 'on');
    await timedOut('i do not know anymore');
    await risk('i do not want to be here');
    await clean('okay');
    expect(crisisRiskThisCall(CALL)).toBe(true);
  });

  it('on: a pattern match or the script keeps the risk, before or after the timeout', async () => {
    vi.stubEnv(FLAG, 'on');
    notePatternRisk(CALL, { indicators: ['explicit_crisis_language'] });
    await timedOut('i guess so');
    await clean('okay');
    expect(crisisRiskThisCall(CALL)).toBe(true);
    resetCrisisCallRisk();
    await timedOut('i guess so');
    noteCrisisRisk(CALL);
    await clean('okay');
    expect(crisisRiskThisCall(CALL)).toBe(true);
  });

  it('on: a read still in flight holds the hang-up', async () => {
    vi.stubEnv(FLAG, 'on');
    await timedOut('hmm');
    let finish: (v: { risk: string }) => void = () => undefined;
    const slow = trackCrisisRead(
      CALL,
      'wait',
      new Promise<{ risk: string }>((r) => {
        finish = r;
      })
    );
    await clean('okay');
    expect(holdEndCallForCrisis(CALL, 'phone')).toBe(true);
    finish({ risk: 'none' });
    await slow;
    expect(holdEndCallForCrisis(CALL, 'phone')).toBe(false);
  });
});
