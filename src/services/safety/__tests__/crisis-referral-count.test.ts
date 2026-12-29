import { beforeEach, describe, expect, it } from 'vitest';
import {
  countCrisisReferral,
  referralFields,
  referralMonth,
  resetCrisisReferralCounts,
  type ReferralCountStore,
} from '../crisis-referral-count.js';

const ON = { CRISIS_REFERRAL_COUNT: 'on' };
const OFF = { CRISIS_REFERRAL_COUNT: 'off' };
const NOW = new Date('2027-07-04T12:00:00Z');

function memoryStore(): ReferralCountStore & {
  writes: Array<{ month: string; fields: string[] }>;
} {
  const writes: Array<{ month: string; fields: string[] }> = [];
  return {
    writes,
    add: async (month, fields) => {
      writes.push({ month, fields: [...fields] });
    },
  };
}

describe('crisis referral count (CRISIS_REFERRAL_COUNT)', () => {
  beforeEach(() => resetCrisisReferralCounts());

  it('flag off counts nothing', async () => {
    const store = memoryStore();
    await countCrisisReferral('voice', ['988'], { env: OFF, now: NOW, store });
    expect(store.writes).toEqual([]);
  });

  it('counts a voice 988 referral in the month document, with no ids in it', async () => {
    const store = memoryStore();
    await countCrisisReferral('voice', ['988'], { call: 'room-0001', env: ON, now: NOW, store });
    expect(store.writes).toEqual([{ month: '2027-07', fields: ['voice_988', 'voice_total'] }]);
    expect(JSON.stringify(store.writes)).not.toContain('room-0001');
  });

  it('counts an imminent voice referral as both 988 and 911', async () => {
    const store = memoryStore();
    await countCrisisReferral('voice', ['988', '911'], {
      call: 'room-0002',
      env: ON,
      now: NOW,
      store,
    });
    expect(store.writes[0]?.fields).toEqual(['voice_988', 'voice_911', 'voice_total']);
  });

  it('counts one call once per line, and a later 911 on that call once', async () => {
    const store = memoryStore();
    const opts = { call: 'room-0003', env: ON, now: NOW, store };
    await countCrisisReferral('voice', ['988'], opts);
    await countCrisisReferral('voice', ['988'], opts);
    await countCrisisReferral('voice', ['988', '911'], opts);
    expect(store.writes.map((w) => w.fields)).toEqual([
      ['voice_988', 'voice_total'],
      ['voice_911', 'voice_total'],
    ]);
  });

  it('counts every crisis text, since a text has no call to dedupe on', async () => {
    const store = memoryStore();
    await countCrisisReferral('sms', ['988', '911'], { env: ON, now: NOW, store });
    await countCrisisReferral('sms', ['988', '911'], { env: ON, now: NOW, store });
    expect(store.writes).toHaveLength(2);
    expect(store.writes[0]?.fields).toEqual(['sms_988', 'sms_911', 'sms_total']);
  });

  it('a failed write never rejects', async () => {
    const store: ReferralCountStore = { add: () => Promise.reject(new Error('unavailable')) };
    await expect(
      countCrisisReferral('sms', ['988'], { env: ON, now: NOW, store })
    ).resolves.toBeUndefined();
  });

  it('names the month in UTC and adds no total for no lines', () => {
    expect(referralMonth(new Date('2027-07-31T23:30:00-08:00'))).toBe('2027-08');
    expect(referralFields('voice', [])).toEqual([]);
  });
});
