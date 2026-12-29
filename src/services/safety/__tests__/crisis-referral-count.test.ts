import { describe, expect, it } from 'vitest';
import {
  countTextReferral,
  countVoiceReferral,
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
  it('flag off counts nothing', async () => {
    const store = memoryStore();
    await countVoiceReferral('room-0000', { env: OFF, now: NOW, store });
    await countTextReferral({ env: OFF, now: NOW, store });
    expect(store.writes).toEqual([]);
  });

  it('counts a voice 988 referral in the month document, with no ids in it', async () => {
    const store = memoryStore();
    await countVoiceReferral('room-0001', { env: ON, now: NOW, store });
    expect(store.writes).toEqual([{ month: '2027-07', fields: ['voice_988', 'voice_total'] }]);
    expect(JSON.stringify(store.writes)).not.toContain('room-0001');
  });

  it('counts one call once', async () => {
    const store = memoryStore();
    const opts = { env: ON, now: NOW, store };
    await countVoiceReferral('room-0003', opts);
    await countVoiceReferral('room-0003', opts);
    await countVoiceReferral('room-0004', opts);
    expect(store.writes).toHaveLength(2);
  });

  it('counts every crisis text as 988 and 911, since a text has no call to dedupe on', async () => {
    const store = memoryStore();
    await countTextReferral({ env: ON, now: NOW, store });
    await countTextReferral({ env: ON, now: NOW, store });
    expect(store.writes).toHaveLength(2);
    expect(store.writes[0]?.fields).toEqual(['sms_988', 'sms_911', 'sms_total']);
  });

  it('a failed write never rejects', async () => {
    const store: ReferralCountStore = { add: async () => Promise.reject(new Error('unavailable')) };
    await expect(countTextReferral({ env: ON, now: NOW, store })).resolves.toBeUndefined();
  });

  it('names the month in UTC', async () => {
    const store = memoryStore();
    await countTextReferral({ env: ON, now: new Date('2027-07-31T23:30:00-08:00'), store });
    expect(store.writes[0]?.month).toBe('2027-08');
  });
});
