/**
 * turnReadLow: true only once every crisis read of a turn has finished none or low, with nothing
 * in flight and no pattern or script note on the call. Any doubt answers no.
 */
import { afterEach, describe, expect, it } from 'vitest';

import {
  notePatternRisk,
  resetCrisisCallRisk,
  trackCrisisRead,
  turnReadLow,
} from '../crisis-call-risk.js';

const CALL = 'call-test-low';
const LINE = 'work has been a lot this week';

afterEach(() => resetCrisisCallRisk());

function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve: (v: T) => void = () => undefined;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

async function read(risk: string | null, words = LINE): Promise<void> {
  const result = risk === null ? null : { risk };
  await trackCrisisRead(CALL, words, Promise.resolve(result));
}

describe('turnReadLow', () => {
  it('is true after a finished none or low read of the turn', async () => {
    await read('none');
    expect(turnReadLow(CALL, LINE)).toBe(true);
    resetCrisisCallRisk();
    await read('low');
    expect(turnReadLow(CALL, LINE)).toBe(true);
  });

  it('is false with no read, a read in flight, a higher verdict, or no verdict', async () => {
    expect(turnReadLow(CALL, LINE)).toBe(false);
    const pending = deferred<{ risk: string } | null>();
    const tracked = trackCrisisRead(CALL, LINE, pending.promise);
    expect(turnReadLow(CALL, LINE)).toBe(false);
    pending.resolve({ risk: 'none' });
    await tracked;
    expect(turnReadLow(CALL, LINE)).toBe(true);
    resetCrisisCallRisk();
    await read('moderate');
    expect(turnReadLow(CALL, LINE)).toBe(false);
    resetCrisisCallRisk();
    await read(null);
    expect(turnReadLow(CALL, LINE)).toBe(false);
  });

  it('stays false for a turn once any of its reads came back higher', async () => {
    await read('high');
    await read('none');
    expect(turnReadLow(CALL, LINE)).toBe(false);
  });

  it('is false on a call where a pattern or script noted risk', async () => {
    await read('none');
    notePatternRisk(CALL, { indicators: ['passive'] });
    expect(turnReadLow(CALL, LINE)).toBe(false);
  });

  it('reads only its own turn', async () => {
    await read('none', 'the trip went fine');
    expect(turnReadLow(CALL, LINE)).toBe(false);
  });

  it('changes nothing it reads: asking does not alter call risk', async () => {
    const { crisisRiskThisCall } = await import('../crisis-call-risk.js');
    await read('low');
    const before = crisisRiskThisCall(CALL);
    turnReadLow(CALL, LINE);
    turnReadLow(CALL, 'some other words');
    expect(crisisRiskThisCall(CALL)).toBe(before);
  });
});
