/**
 * CONFIRM_KEEP_ANSWER: when the model calls the tool again for the call already read back, the
 * owner's answer to that read-back is judged first, so a yes they already gave places it once.
 *
 * Prod 12-23 and 12-26 (OUTREACH_SERVER_CONFIRM on for the owner): the consent judge read "yes",
 * and 0.3 s later the model's repeat call logged "kept the stored read-back". The answer window
 * restarted over the yes, Ferni was told to read the whole thing again, and no call went out.
 * Why: Ferni's read-back ends in a question, so it does not count as a read-back until the
 * classifier says so, and the owner's yes came before it did. The settle timer never started (the
 * yes wasn't a yes yet), and the repeat call judged without waiting and threw the yes away.
 *
 * Drives the real gate around a stand-in call tool (consent-call-harness.ts). Only the two model
 * calls are stubbed: Ferni's turn classifier (slow on purpose) and the consent judge.
 * Paraphrased; no real names or numbers.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConsentAsk, type ConsentAsk } from '../consent-judge.js';
import { setReadBackAsk } from '../consent-readback.js';
import { SERVER_CONFIRM_SETTLE_MS } from '../outreach-confirm-family.js';
import { fairJudge, liveCall, sends } from './consent-call-harness.js';

const READ_BACK = "I'm ready to call Dad at the number ending 0002. Should I go ahead?";
const ASK_ONCE = 'Just to be sure: call Dad now?';
/** Ferni's turn classifier, answering "read-back" after `ms`, as the model does. */
const readBackAfter =
  (ms: number): ConsentAsk =>
  async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });
    return '{"kind":"readback"}';
  };
/** The read-back names what the call is for, so a changed purpose reads back differently. */
const about = (args: Record<string, unknown>): string =>
  typeof args.purpose === 'string' ? `, to ${args.purpose}` : '';
const DAD_HI = { contactQuery: 'my dad', purpose: 'say hi' };

/** The tool's first call is read back; Ferni says it; the classifier takes `classifyMs`. */
async function readBack(classifyMs: number) {
  setReadBackAsk(readBackAfter(classifyMs));
  const call = liveCall('callOnBehalf', 'a call', about);
  expect(await call.call('c1', DAD_HI)).toContain('NOT SENT YET');
  call.ferni(READ_BACK);
  return call;
}
/** The model calls the tool again; the classifier and judge run on the fake clock meanwhile. */
async function callAgain(
  call: ReturnType<typeof liveCall>,
  callId: string,
  args: Record<string, unknown> = DAD_HI
) {
  const reply = call.call(callId, args);
  await vi.advanceTimersByTimeAsync(1000);
  return reply;
}
/** The owner goes quiet long enough for the server to send a settled yes. */
const settle = async () => vi.advanceTimersByTimeAsync(SERVER_CONFIRM_SETTLE_MS + 500);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.stubEnv('OUTREACH_SERVER_CONFIRM', 'on');
  vi.stubEnv('CALL_CONSENT_CLASSIFIER', 'on');
  vi.stubEnv('CONFIRM_KEEP_ANSWER', 'on');
  setConsentAsk(fairJudge);
});
afterEach(() => {
  setConsentAsk(undefined);
  setReadBackAsk(undefined);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  sends.length = 0;
});

describe('CONFIRM_KEEP_ANSWER: a yes before the repeat call places it once', () => {
  it('replays 12-26: a yes said while the read-back is still being classified places the call', async () => {
    const call = await readBack(200);
    call.owner('Yes, go ahead.');
    expect(await callAgain(call, 'c2')).toContain('Calling Dad now.');
    await settle();
    expect(sends).toHaveLength(1);
    expect(await callAgain(call, 'c3')).toMatch(/^Already placed/);
    expect(sends).toHaveLength(1);
  });

  it('off: main throws that yes away and asks for the whole read-back again (the loop)', async () => {
    vi.stubEnv('CONFIRM_KEEP_ANSWER', 'off');
    const call = await readBack(200);
    call.owner('Yes, go ahead.');
    const reply = await callAgain(call, 'c2');
    expect(reply).toContain('still waiting');
    expect(reply).toContain('word for word');
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sends).toHaveLength(0);
  });

  it('the same yes places it with no repeat call at all, once the read-back is classified', async () => {
    const call = await readBack(200);
    call.owner('Yes, go ahead.');
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(sends).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sends).toHaveLength(1);
  });

  it('off: that yes alone places nothing (the server never looks again)', async () => {
    vi.stubEnv('CONFIRM_KEEP_ANSWER', 'off');
    const call = await readBack(200);
    call.owner('Yes, go ahead.');
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(sends).toHaveLength(0);
  });

  it('a yes then a change of mind before it settles places nothing', async () => {
    const call = await readBack(200);
    call.owner('Yes, go ahead.');
    await vi.advanceTimersByTimeAsync(500);
    call.owner('Actually no, wait.');
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(sends).toHaveLength(0);
  });

  it('a classifier slower than the wait gets one short question, not the read-back; the next yes places', async () => {
    const call = await readBack(5000);
    call.owner('Yes, go ahead.');
    const reply = await callAgain(call, 'c2');
    expect(reply).toContain(ASK_ONCE);
    expect(reply).not.toContain('word for word');
    expect(sends).toHaveLength(0);
    call.ferni(ASK_ONCE);
    call.owner('Yes.');
    expect(await callAgain(call, 'c3')).toContain('Calling Dad now.');
    await settle();
    expect(sends).toHaveLength(1);
  });
});

describe('CONFIRM_KEEP_ANSWER: nothing else places it, and it never loops', () => {
  it('a no, then repeat calls: an honest line, never read back again', async () => {
    const call = await readBack(0);
    await vi.advanceTimersByTimeAsync(10);
    call.owner('No, not now.');
    for (const id of ['c2', 'c3', 'c4']) {
      const reply = await callAgain(call, id);
      expect(reply).toContain('Nothing was sent');
      expect(reply).not.toContain('NOT SENT YET');
    }
    await settle();
    expect(sends).toHaveLength(0);
  });

  it('a hedge asks once; a second hedge cancels; further calls stay closed', async () => {
    const call = await readBack(0);
    await vi.advanceTimersByTimeAsync(10);
    call.owner('Hmm, maybe.');
    expect(await callAgain(call, 'c2')).toContain(ASK_ONCE);
    call.ferni(ASK_ONCE);
    call.owner('I guess, I dunno.');
    expect(await callAgain(call, 'c3')).toContain("I won't call Dad");
    expect(await callAgain(call, 'c4')).toContain('Nothing was sent');
    await settle();
    expect(sends).toHaveLength(0);
  });

  it('a yes, then the call changes what it is for: a fresh read-back of the new one, nothing sent', async () => {
    const call = await readBack(0);
    await vi.advanceTimersByTimeAsync(10);
    call.owner('Yes, go ahead.');
    const changed = { contactQuery: 'my dad', purpose: "tell him I'm running late" };
    const reply = await call.call('c2', changed);
    expect(reply).toContain('NOT SENT YET');
    expect(reply).toContain("tell him I'm running late");
    await settle();
    expect(sends).toHaveLength(0);
  });

  it('off: main sends the old read-back when the repeat call asks for something else', async () => {
    vi.stubEnv('CONFIRM_KEEP_ANSWER', 'off');
    const call = await readBack(0);
    await vi.advanceTimersByTimeAsync(10);
    call.owner('Yes, go ahead.');
    const changed = { contactQuery: 'my dad', purpose: "tell him I'm running late" };
    expect(await call.call('c2', changed)).toContain('Calling Dad now.');
    expect(sends).toEqual([expect.objectContaining({ purpose: 'say hi' })]);
  });

  it('a yes said over Ferni, then the repeat call: nothing sent', async () => {
    const call = await readBack(0);
    await vi.advanceTimersByTimeAsync(10);
    call.ownerOver('Yes, go ahead.');
    expect(await callAgain(call, 'c2')).not.toContain('Calling Dad');
    await settle();
    expect(sends).toHaveLength(0);
  });

  it('a crisis turn before the yes, then the repeat call: nothing sent, either answer rule', async () => {
    for (const rule of ['off', 'on']) {
      vi.stubEnv('OUTREACH_NO_ANSWERS_READBACK', rule);
      const call = await readBack(0);
      await vi.advanceTimersByTimeAsync(10);
      call.owner("Honestly I don't want to be here anymore.");
      call.owner('Yes, go ahead.');
      expect(await callAgain(call, `c2-${rule}`)).not.toContain('Calling Dad');
      await settle();
      expect(sends).toHaveLength(0);
    }
  });
});
