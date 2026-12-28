/**
 * CALL_READBACK_ERRAND_TIMES (#6425): a time in the errand ("tell him I land at 2:40") is the
 * call's own, so Ferni reading it back isn't "another time", and the owner's yes places the call.
 *
 * Before (prod 12-28 14:31, session AJ_hHNpG5F7RZEv): the owner asked Ferni to call their mom to
 * say they'd be there at 2:40 and needed a ride. Ferni read it back with "landing at 2:40", the
 * veto read "240" as another number, the yes never counted, and nothing rang. Paraphrased here
 * with a fictional dad and a 555 number.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConsentAsk } from '../consent-judge.js';
import { setReadBackAsk } from '../consent-readback.js';
import { alwaysReadBack, fairJudge, liveCall, sends } from './consent-call-harness.js';

const ERRAND = 'to tell him you will be landing at 2:40 and need a ride';
const READ_BACK =
  'Got it, so I will call Dad at the number ending 0002 to tell him you will be landing at 2:40 and need a ride. Should I go ahead and place that call for you right now?';

beforeEach(() => {
  setReadBackAsk(alwaysReadBack);
  setConsentAsk(fairJudge);
});
afterEach(() => {
  setConsentAsk(undefined);
  setReadBackAsk(undefined);
  vi.unstubAllEnvs();
  sends.length = 0;
});

describe('CALL_READBACK_ERRAND_TIMES', () => {
  it("replays 12-28: a read-back with the errand's own 2:40 still takes the yes", async () => {
    vi.stubEnv('CALL_READBACK_ERRAND_TIMES', 'on');
    const call = liveCall('callOnBehalf', 'a call', ERRAND);
    expect(await call.call('c1')).toContain('NOT SENT YET');
    call.ferni(READ_BACK);
    call.owner('Yes, go ahead.');
    await call.call('c2');
    expect(sends).toHaveLength(1);
  });

  it('a time the errand never said is still another time', async () => {
    vi.stubEnv('CALL_READBACK_ERRAND_TIMES', 'on');
    const call = liveCall('callOnBehalf', 'a call', ERRAND);
    await call.call('c1');
    call.ferni(READ_BACK.replace('2:40', '3:15'));
    call.owner('Yes, go ahead.');
    await call.call('c2');
    expect(sends).toHaveLength(0);
  });

  it('off: the 2:40 vetoes the read-back and the yes places nothing (the 12-28 behaviour)', async () => {
    vi.stubEnv('CALL_READBACK_ERRAND_TIMES', 'off');
    const call = liveCall('callOnBehalf', 'a call', ERRAND);
    await call.call('c1');
    call.ferni(READ_BACK);
    call.owner('Yes, go ahead.');
    await call.call('c2');
    expect(sends).toHaveLength(0);
  });
});
