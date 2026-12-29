/**
 * CRISIS_REFERRAL_COUNT on texts: each crisis reply (it names 988 and 911) adds to the month's
 * tally, with no words and no number. The reply is the same with the flag on or off.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setImmediate as tick } from 'node:timers/promises';

const writes = vi.hoisted(() => [] as Array<{ doc: string; data: Record<string, unknown> }>);
vi.mock('../../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: () => ({
    collection: () => ({
      doc: (doc: string) => ({
        set: vi.fn(async (data: Record<string, unknown>) => {
          writes.push({ doc, data });
        }),
      }),
    }),
  }),
}));

import { SMS_CRISIS_REPLY, smsCrisisReply, type SmsCrisisRead } from '../sms-crisis-screen.js';

const read = (crisis: boolean) => async (): Promise<SmsCrisisRead> => ({
  crisis,
  pattern: crisis,
  risk: crisis ? 'crisis' : null,
});
const TEXT = 'I want to kill myself, text me back at 555-0142';
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await tick();
  await vi.dynamicImportSettled();
  for (let i = 0; i < 5; i++) await tick();
};
const fields = (): string[] =>
  writes.flatMap((w) => Object.keys(w.data).filter((k) => k !== 'updatedAt'));

beforeEach(() => {
  writes.length = 0;
  vi.stubEnv('SMS_CRISIS_SCREEN', 'on');
});
afterEach(() => vi.unstubAllEnvs());

describe('CRISIS_REFERRAL_COUNT on texts', () => {
  it('each crisis text counts 988 and 911 once, with no words or number kept', async () => {
    vi.stubEnv('CRISIS_REFERRAL_COUNT', 'on');
    expect(await smsCrisisReply(TEXT, read(true))).toBe(SMS_CRISIS_REPLY);
    expect(await smsCrisisReply(TEXT, read(true))).toBe(SMS_CRISIS_REPLY);
    await settle();
    expect(fields()).toEqual(Array(2).fill(['sms_988', 'sms_911', 'sms_total']).flat());
    const stored = JSON.stringify(writes).toLowerCase();
    for (const word of ['kill', 'myself', '555-0142']) expect(stored).not.toContain(word);
  });

  it('a text that is not a crisis counts nothing', async () => {
    vi.stubEnv('CRISIS_REFERRAL_COUNT', 'on');
    expect(await smsCrisisReply('see you at 6', read(false))).toBeNull();
    await settle();
    expect(writes).toEqual([]);
  });

  it('flag off counts nothing and the reply is the same', async () => {
    expect(await smsCrisisReply(TEXT, read(true))).toBe(SMS_CRISIS_REPLY);
    await settle();
    expect(writes).toEqual([]);
  });
});
