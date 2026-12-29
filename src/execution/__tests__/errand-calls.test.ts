import { describe, expect, it, vi } from 'vitest';
import { applySignal, memoryStore } from '../../services/errands/__tests__/memory-store.js';
import {
  RETRY_POLICY,
  startErrand,
  type Effect,
  type Errand,
  type NewErrand,
} from '../../services/errands/index.js';
import { placeErrandCall, watchErrandCalls, type CallWatchDeps } from '../errand-calls.js';
import { errandDispatcher } from '../errand-dispatch.js';

const NOW = new Date('2026-10-20T14:00:00.000Z'); // Tuesday 10:00 in New York
const SLOT = '2026-10-22T15:00:00.000Z'; // Thursday 11:00 in New York
const INPUT: NewErrand = {
  userId: 'user_1',
  kind: 'appointment',
  goal: 'a dental cleaning',
  zone: 'America/New_York',
  constraints: {
    prefs: ['mornings'],
    partySize: 1,
    window: { from: '2026-10-21T12:00:00.000Z', to: '2026-10-24T21:00:00.000Z' },
  },
  env: 'test',
};
const PLACE = { placeId: 'place_1', name: 'Bright Smiles', phone: '+15550100101', why: 'near' };
const CALL_KEY = 'err_1:call:place_1:1';

type CallEffect = Extract<Effect, { kind: 'call' }>;
const callEffect = (purpose: 'ask' | 'accept' = 'ask'): CallEffect => ({
  kind: 'call',
  placeId: 'place_1',
  purpose,
  approval: { verb: purpose === 'ask' ? 'call' : 'book', placeIds: ['place_1'] },
  idemKey: CALL_KEY,
  retry: RETRY_POLICY.call,
});

const row = (store: ReturnType<typeof memoryStore>): Errand => {
  const e = store.rows.get('err_1');
  if (!e) throw new Error('no errand');
  return e;
};

/** An errand whose one place is being called, as the owner's verified yes leaves it. */
async function calling(): Promise<ReturnType<typeof memoryStore>> {
  const store = memoryStore();
  await startErrand({ store, now: () => NOW }, INPUT, [PLACE]);
  await applySignal(
    store,
    'err_1',
    { type: 'line_type_found', placeId: 'place_1', lineType: 'landline' },
    NOW
  );
  const q = row(store).pending;
  if (!q) throw new Error('no question');
  await applySignal(
    store,
    'err_1',
    { type: 'owner_confirmed', questionId: q.id, method: 'spoken_yes', speakerVerified: true },
    NOW
  );
  return store;
}

const ACCEPT_KEY = 'err_1:call:place_1:2';

/** The ask call came back with a time and the owner said book it: the accept call is live. */
async function accepting(): Promise<ReturnType<typeof memoryStore>> {
  const store = await calling();
  const offer = {
    type: 'call_outcome',
    placeId: 'place_1',
    status: 'offered',
    when: SLOT,
  } as const;
  await applySignal(store, 'err_1', offer, NOW);
  const q = row(store).pending;
  if (!q) throw new Error('no question');
  await applySignal(
    store,
    'err_1',
    { type: 'owner_confirmed', questionId: q.id, method: 'spoken_yes', speakerVerified: true },
    NOW
  );
  return store;
}

type Req = Parameters<Parameters<typeof placeErrandCall>[0]>[0];

/** The request placeErrandCall hands the call path. */
async function requestFor(e: Errand, f: CallEffect): Promise<Req> {
  let seen: Req | null = null;
  await placeErrandCall(
    async (req) => {
      seen = req;
      return { ok: true, callId: 'call_42' };
    },
    e,
    f
  );
  if (!seen) throw new Error('nothing placed');
  return seen;
}

describe('the call request', () => {
  it('asks for times in the window and books nothing on an ask call', async () => {
    const store = await calling();
    const req = await requestFor(row(store), callEffect('ask'));

    expect(req).toMatchObject({
      userId: 'user_1',
      userTimezone: 'America/New_York',
      businessName: 'Bright Smiles',
      phoneNumber: '+15550100101',
      domain: 'healthcare',
      details: 'Party of 1. Preferences: mornings.',
    });
    expect(req.purpose).toContain('between Wed, Oct 21, 8:00 AM and Sat, Oct 24, 5:00 PM');
    expect(req.purpose).toContain('book nothing yet');
    expect(req.purpose).toContain('never a card, bank or payment detail');
  });

  it('books the offered slot, in the owner zone, on an accept call', async () => {
    const store = await calling();
    const offered: Errand = {
      ...row(store),
      outcome: { status: 'offered', placeId: 'place_1', when: SLOT },
    };
    const req = await requestFor(offered, callEffect('accept'));

    expect(req.purpose).toMatch(/^Book Thu, Oct 22, 11:00 AM for: a dental cleaning\./);
    expect(req.purpose).toContain('confirmation number');
    expect(req.purpose).toContain('never a card, bank or payment detail');
  });

  it('dials nothing for a place that is not on the errand', async () => {
    const store = await calling();
    const place = vi.fn(async () => ({ ok: true, callId: 'call_42' }));
    const f = { ...callEffect(), placeId: 'place_9' };

    await expect(placeErrandCall(place, row(store), f)).rejects.toMatchObject({
      message: 'errand_call_no_candidate',
      neverSent: true,
    });
    expect(place).not.toHaveBeenCalled();
  });
});

describe('placeErrandCall', () => {
  it('keeps the call id as the provider ref', async () => {
    const store = await calling();
    const place = vi.fn(async () => ({ ok: true, callId: 'call_42', status: 'initiating' }));

    await expect(placeErrandCall(place, row(store), callEffect())).resolves.toEqual({
      providerRef: 'call_42',
    });
    expect(place).toHaveBeenCalledTimes(1);
  });

  it('fails as never sent, with the reason, when nothing was dialled', async () => {
    const store = await calling();
    const place = vi.fn(async () => ({ ok: false, reason: 'consent_refused' }));

    await expect(placeErrandCall(place, row(store), callEffect())).rejects.toMatchObject({
      message: 'errand_call_consent_refused',
      neverSent: true,
    });
  });
});

describe('what a reported call does to the errand', () => {
  type Report = Partial<NonNullable<Awaited<ReturnType<CallWatchDeps['readResult']>>>>;
  const report = (r: Report) => ({ status: 'completed', objectiveAchieved: true, ...r });

  async function settle(r: Report, accept = false): Promise<Errand> {
    const store = accept ? await accepting() : await calling();
    store.refs.set(accept ? ACCEPT_KEY : CALL_KEY, 'call_42');
    await watchErrandCalls({ store, readResult: async () => report(r), now: () => NOW });
    return row(store);
  }

  it.each([
    [{ status: 'voicemail' }, 'voicemail'],
    [{ status: 'no_answer' }, 'no_answer'],
    [{ status: 'busy' }, 'no_answer'],
    [{ status: 'failed' }, 'no_answer'],
    [{ notPlaced: 'agent_not_joined' }, 'no_answer'],
    [{ objectiveAchieved: false }, 'declined'],
    [{}, 'offered'],
  ])('reads %j as %s', async (r, status) => {
    expect((await settle(r)).outcome?.status).toBe(status);
  });

  it('books a confirmed slot from an accept call', async () => {
    const e = await settle({ booking: { when: SLOT, confirmation: 'A1' } }, true);
    expect(e.outcome).toMatchObject({ status: 'booked', when: SLOT, confirmation: 'A1' });
  });

  it('asks the owner to keep a slot booked on a call that was only to ask', async () => {
    const e = await settle({ booking: { when: SLOT, confirmation: 'A1' } });
    expect(e.outcome).toMatchObject({ status: 'offered', when: SLOT, confirmation: 'A1' });
    expect(e.pending?.action).toEqual({ verb: 'book', placeIds: ['place_1'] });
  });

  it('counts a slot with no confirmation and no read-back only as an offer', async () => {
    expect((await settle({ booking: { when: SLOT } })).outcome?.status).toBe('offered');
  });

  it('leaves a call nobody could read to the deadline', async () => {
    const e = await settle({ status: 'unconfirmed' });
    expect(e.outcome).toBeUndefined();
    expect(e.candidates[0].status).toBe('calling');
  });

  it('asks the owner when the place wants a card, and books nothing', async () => {
    const e = await settle({ booking: { when: SLOT, readBack: true, requiresPayment: true } });
    expect(e.outcome?.status).toBe('needs_owner');
    expect(e.candidates[0].status).toBe('needs_owner');
  });
});

describe('watchErrandCalls', () => {
  it('books the errand from a call that reported a confirmed slot', async () => {
    const store = await accepting();
    expect(row(store).candidates[0]).toMatchObject({ status: 'calling', callKey: ACCEPT_KEY });
    store.refs.set(ACCEPT_KEY, 'call_42');
    const readResult = vi.fn(async () => ({
      status: 'completed',
      objectiveAchieved: true,
      booking: { when: SLOT, confirmation: 'A1' },
    }));

    const out = await watchErrandCalls({ store, readResult, now: () => NOW });

    expect(out).toEqual({ watched: 1, settled: 1 });
    expect(readResult).toHaveBeenCalledWith('call_42', 'user_1');
    expect(row(store).outcome).toMatchObject({
      status: 'booked',
      when: SLOT,
      confirmation: 'A1',
      evidence: 'call_42',
    });
  });

  it('changes nothing while the call has not reported', async () => {
    const store = await calling();
    store.refs.set(CALL_KEY, 'call_42');
    const before = row(store).revision;

    const out = await watchErrandCalls({ store, readResult: async () => null, now: () => NOW });

    expect(out).toEqual({ watched: 1, settled: 0 });
    expect(row(store).revision).toBe(before);
  });

  it('reads no result before the runner saved a call id', async () => {
    const store = await calling();
    const readResult = vi.fn(async () => null);

    await watchErrandCalls({ store, readResult, now: () => NOW });

    expect(readResult).not.toHaveBeenCalled();
  });
});

describe('errandDispatcher call', () => {
  const deps = { lookupLine: async () => 'landline' as const, report: async () => true };

  it('places the call through the given call path', async () => {
    const store = await calling();
    const placeCall = vi.fn(async () => ({ ok: true, callId: 'call_42' }));
    const dispatch = errandDispatcher({ store, ...deps, placeCall });

    await expect(dispatch(row(store), callEffect())).resolves.toEqual({ providerRef: 'call_42' });
  });

  it('refuses a call as never sent without a call path', async () => {
    const store = await calling();
    const dispatch = errandDispatcher({ store, ...deps });

    await expect(dispatch(row(store), callEffect())).rejects.toMatchObject({ neverSent: true });
  });
});
