/**
 * A line said while a safety read holds the call waits for the read's answer
 * (SAVE_TURNS_AFTER_READS=on): saved when the read finds nothing, dropped when it holds the call.
 * Off, it is dropped at once, as before. The holds are the real ones (utils/sexual-topic-hold.ts,
 * utils/crisis-memory-hold.ts). Fixtures are fictional.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  beginCrisisRead,
  CRISIS_READ_WAIT,
  holdForCrisis,
  resetCrisisMemoryHold,
} from '../../../utils/crisis-memory-hold.js';
import {
  beginSexualRead,
  holdForSexualTopic,
  resetSexualTopicHold,
} from '../../../utils/sexual-topic-hold.js';
import { createTurnSaver } from '../turn-saver.js';

const CALL = 'turn-saver-call';
const CALLER = 'turn-saver-caller';
const flush = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

function saver(write?: (line: string) => Promise<void>) {
  const saved: string[] = [];
  const keep = async (line: string): Promise<void> => void saved.push(line);
  return { saved, ...createTurnSaver({ sessionId: CALL, userId: CALLER, write: write ?? keep }) };
}

beforeEach(() => {
  vi.stubEnv('SEXUAL_TOPIC_BOUNDARY', 'on');
  vi.stubEnv('SAVE_TURNS_AFTER_READS', 'on');
});
afterEach(() => {
  vi.useRealTimers();
  resetSexualTopicHold();
  resetCrisisMemoryHold();
  vi.unstubAllEnvs();
});

describe('a line said while a safety read runs', () => {
  it('is saved once, after the read finds nothing', async () => {
    const { save, saved } = saver();
    const read = beginSexualRead(CALL, CALLER);
    save('I planted tulips by the shed.');
    await flush();
    expect(saved).toEqual([]);
    read.end();
    await flush();
    expect(saved).toEqual(['I planted tulips by the shed.']);
  });

  it('is dropped when the read holds the call', async () => {
    const { save, saved, settled } = saver();
    const read = beginSexualRead(CALL, CALLER);
    save('I planted tulips by the shed.');
    holdForSexualTopic(CALL, CALLER);
    read.end();
    await settled();
    expect(saved).toEqual([]);
  });

  it('is dropped when a crisis read holds the call meanwhile', async () => {
    const { save, saved, settled } = saver();
    const read = beginSexualRead(CALL, CALLER);
    save('I planted tulips by the shed.');
    holdForCrisis(CALL);
    read.end();
    await settled();
    expect(saved).toEqual([]);
  });

  it("waits for the next turn's read too, when that starts before this one ends", async () => {
    const { save, saved } = saver();
    const first = beginSexualRead(CALL, CALLER);
    save('I planted tulips by the shed.');
    const second = beginSexualRead(CALL, CALLER);
    first.end();
    await flush();
    expect(saved).toEqual([]);
    second.end();
    await flush();
    expect(saved).toEqual(['I planted tulips by the shed.']);
  });

  it('is dropped at the limit when a crisis read never settles, and nothing waits longer', async () => {
    vi.useFakeTimers();
    const { save, saved, settled } = saver();
    beginCrisisRead(CALL, 'never settles');
    const read = beginSexualRead(CALL, CALLER);
    save('I planted tulips by the shed.');
    let done = false;
    void settled().then(() => {
      done = true;
    });
    read.end(); // nothing holds the call now, but the line's reads never all settled
    await vi.advanceTimersByTimeAsync(CRISIS_READ_WAIT.settleMs - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(saved).toEqual([]);
  });

  it('one limit covers every read a line waits for, not one each', async () => {
    vi.useFakeTimers();
    const { save, saved, settled } = saver();
    const first = beginSexualRead(CALL, CALLER);
    save('I planted tulips by the shed.');
    let done = false;
    void settled().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(CRISIS_READ_WAIT.settleMs - 1000);
    beginSexualRead(CALL, CALLER);
    first.end();
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toBe(true);
    expect(saved).toEqual([]);
  });

  it('is dropped at once with the flag off, even when the read finds nothing', async () => {
    vi.stubEnv('SAVE_TURNS_AFTER_READS', 'off');
    const { save, saved, settled } = saver();
    const read = beginSexualRead(CALL, CALLER);
    save('I planted tulips by the shed.');
    read.end();
    await settled();
    await flush();
    expect(saved).toEqual([]);
  });
});

describe('the rest of the call', () => {
  it('a line with no read running is saved at once', () => {
    const { save, saved } = saver();
    save('The kettle is on.');
    expect(saved).toEqual(['The kettle is on.']);
  });

  it('a held call saves nothing, and has nothing to wait for', async () => {
    holdForSexualTopic(CALL, CALLER);
    const { save, saved, settled } = saver();
    save('The kettle is on.');
    await settled();
    expect(saved).toEqual([]);
  });

  it('a crisis-held call saves nothing, and the turn never waits on a line that does', async () => {
    const { save, saved, settled } = saver();
    const read = beginSexualRead(CALL, CALLER);
    expect(save('I planted tulips by the shed.')).toBeUndefined(); // not a promise to await
    holdForCrisis(CALL);
    save('The kettle is on.');
    read.end();
    await settled();
    expect(saved).toEqual([]);
  });

  it('settled waits for the write of a line that waited, not only for its read', async () => {
    let finishWrite: () => void = () => undefined;
    const written = new Promise<void>((resolve) => {
      finishWrite = resolve;
    });
    const { save, settled } = saver(() => written);
    const read = beginSexualRead(CALL, CALLER);
    save('I planted tulips by the shed.');
    let done = false;
    const end = settled().then(() => {
      done = true;
    });
    read.end();
    await flush();
    expect(done).toBe(false);
    finishWrite();
    await end;
    expect(done).toBe(true);
  });

  it('a failed write is not thrown, now or after a read', async () => {
    const { save, settled } = saver(() => Promise.reject(new Error('store is down')));
    save('The kettle is on.');
    const read = beginSexualRead(CALL, CALLER);
    save('I planted tulips by the shed.');
    read.end();
    await expect(settled()).resolves.toBeUndefined();
  });
});
