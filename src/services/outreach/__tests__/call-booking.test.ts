import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallOutcome } from '../../../tools/domains/telephony/index.js';
import { withCallBooking } from '../call-booking.js';

type Ask = NonNullable<Parameters<typeof withCallBooking>[4]>;

const NOW = new Date('2026-10-20T14:00:00.000Z'); // Tuesday 10:00 in New York
const CALL = {
  callId: 'call_42',
  callType: 'business' as const,
  contact: { name: 'Bright Smiles', phone: '+15550100101' },
  requester: {
    userId: 'user_1',
    name: 'Sam',
    timezone: 'America/New_York',
    originalSessionId: 's1',
  },
};
const TURNS = [
  { role: 'agent' as const, content: 'Hi, I am calling to book a cleaning for Sam.' },
  { role: 'recipient' as const, content: 'Sure, Thursday at 11. Your code is BX-7731.' },
  { role: 'agent' as const, content: 'So Thursday the 22nd at 11 AM, code BX-7731?' },
  { role: 'recipient' as const, content: "Yes, that's right. This is Dana." },
];
const OUTCOME: CallOutcome = {
  callId: 'call_42',
  status: 'completed',
  objectiveAchieved: true,
  outcome: 'Booked.',
};
const reply =
  (r: Record<string, unknown>): Ask =>
  async () =>
    JSON.stringify({
      agreed: 'booked',
      date: '2026-10-22',
      time: '11:00',
      confirmation: 'BX-7731',
      contactName: 'Dana',
      readBack: true,
      wantsPayment: false,
      ...r,
    });

describe('withCallBooking', () => {
  beforeEach(() => vi.stubEnv('ERRANDS', 'on'));
  afterEach(() => vi.unstubAllEnvs());

  it('keeps the slot in UTC, the code the business said, the name and the read-back', async () => {
    const out = await withCallBooking(CALL, TURNS, OUTCOME, NOW, reply({}));

    expect(out.booking).toEqual({
      when: '2026-10-22T15:00:00.000Z',
      confirmation: 'BX-7731',
      contactName: 'Dana',
      readBack: true,
    });
    expect(out.outcome).toBe('Booked.');
  });

  it('drops a confirmation the business never said', async () => {
    const out = await withCallBooking(CALL, TURNS, OUTCOME, NOW, reply({ confirmation: 'ZZ-1' }));
    expect(out.booking?.confirmation).toBeUndefined();
    expect(out.booking?.when).toBe('2026-10-22T15:00:00.000Z');
  });

  it('drops a read-back Ferni never said, or that the business never answered', async () => {
    const unsaid = [TURNS[0], TURNS[1], TURNS[3]];
    const unanswered = TURNS.slice(0, 3);
    for (const turns of [unsaid, unanswered]) {
      const out = await withCallBooking(CALL, turns, OUTCOME, NOW, reply({}));
      expect(out.booking?.readBack).toBeUndefined();
    }
  });

  it('hears an hour Ferni said as a word', async () => {
    const said = [
      ...TURNS.slice(0, 2),
      { role: 'agent' as const, content: 'So Thursday at eleven in the morning?' },
      TURNS[3],
    ];
    const out = await withCallBooking(CALL, said, OUTCOME, NOW, reply({}));
    expect(out.booking?.readBack).toBe(true);
  });

  it('keeps no confirmation or read-back for an offer', async () => {
    const out = await withCallBooking(CALL, TURNS, OUTCOME, NOW, reply({ agreed: 'offered' }));
    expect(out.booking).toEqual({ when: '2026-10-22T15:00:00.000Z', contactName: 'Dana' });
  });

  it.each([
    ['2026-02-30', '11:00'],
    ['2026-10-22', '25:00'],
    ['Thursday', '11:00'],
    ['2026-10-22', ''],
  ])('keeps no time for %s %s', async (date, time) => {
    const out = await withCallBooking(CALL, TURNS, OUTCOME, NOW, reply({ date, time }));
    expect(out.booking?.when).toBeUndefined();
  });

  it('notes a card or deposit ask', async () => {
    const out = await withCallBooking(CALL, TURNS, OUTCOME, NOW, reply({ wantsPayment: true }));
    expect(out.booking?.requiresPayment).toBe(true);
  });

  it.each([
    ['nothing agreed', reply({ agreed: 'none' })],
    ['a reply that is not JSON', (async () => 'sure') as Ask],
    [
      'a model error',
      (async () => {
        throw new Error('down');
      }) as Ask,
    ],
  ])('leaves the outcome as it was on %s', async (_why, ask) => {
    await expect(withCallBooking(CALL, TURNS, OUTCOME, NOW, ask)).resolves.toBe(OUTCOME);
  });

  it('reads nothing with ERRANDS off, for a personal call, or a call nobody answered', async () => {
    const ask = vi.fn(reply({}));
    const missed: CallOutcome = { ...OUTCOME, status: 'no_answer' };
    const personal = { ...CALL, callType: 'personal' as const };

    await withCallBooking(CALL, [TURNS[0]], OUTCOME, NOW, ask);
    await withCallBooking(CALL, TURNS, missed, NOW, ask);
    await withCallBooking(personal, TURNS, OUTCOME, NOW, ask);
    vi.stubEnv('ERRANDS', 'off');
    await withCallBooking(CALL, TURNS, OUTCOME, NOW, ask);

    expect(ask).not.toHaveBeenCalled();
  });
});
