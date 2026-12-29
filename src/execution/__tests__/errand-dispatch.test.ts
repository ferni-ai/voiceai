import { describe, expect, it, vi } from 'vitest';
import { applySignal, memoryStore } from '../../services/errands/__tests__/memory-store.js';
import {
  RETRY_POLICY,
  startErrand,
  type Effect,
  type Errand,
  type NewErrand,
} from '../../services/errands/index.js';
import type { OwnerReport } from '../../services/owner-reports/index.js';
import { errandDispatcher } from '../errand-dispatch.js';

const NOW = new Date('2026-10-20T14:00:00.000Z'); // Tuesday 10:00 in New York
const INPUT: NewErrand = {
  userId: 'user_1',
  kind: 'appointment',
  goal: 'a dental cleaning',
  zone: 'America/New_York',
  constraints: { prefs: [] },
  env: 'test',
};
const PLACE = { placeId: 'place_1', name: 'Bright Smiles', phone: '+15550100101', why: 'near' };
const PLACE_2 = {
  placeId: 'place_2',
  name: 'Main Street Dental',
  phone: '+15550100102',
  why: 'near',
};

async function setup(): Promise<{
  store: ReturnType<typeof memoryStore>;
  reports: OwnerReport[];
  lookupLine: ReturnType<typeof vi.fn>;
  dispatch: ReturnType<typeof errandDispatcher>;
  lookup: Effect;
}> {
  const store = memoryStore();
  await startErrand({ store, now: () => NOW }, INPUT, [PLACE, PLACE_2]);
  const reports: OwnerReport[] = [];
  const lookupLine = vi.fn(async () => 'landline' as const);
  const dispatch = errandDispatcher({
    store,
    lookupLine,
    report: async (r) => {
      reports.push(r);
      return true;
    },
    now: () => NOW,
  });
  const lookup = store.queued.find((f) => f.kind === 'lookup_line_type');
  if (!lookup) throw new Error('no lookup queued');
  return { store, reports, lookupLine, dispatch, lookup };
}

const errand = (store: ReturnType<typeof memoryStore>): Errand => {
  const e = store.rows.get('err_1');
  if (!e) throw new Error('no errand');
  return e;
};

describe('errandDispatcher', () => {
  it('looks a line up and puts it into the errand, which then asks the owner', async () => {
    const { store, lookupLine, dispatch, lookup } = await setup();

    await dispatch(errand(store), lookup);

    expect(lookupLine).toHaveBeenCalledWith('+15550100101');
    expect(errand(store).pending?.action).toEqual({ verb: 'call', placeIds: ['place_1'] });
  });

  it('does not look up a line already looked up on the call', async () => {
    const { store, lookupLine, dispatch, lookup } = await setup();
    const signal = { type: 'line_type_found', placeId: 'place_1', lineType: 'landline' } as const;
    await applySignal(store, 'err_1', signal, NOW);

    await dispatch(errand(store), lookup);

    expect(lookupLine).not.toHaveBeenCalled();
  });

  it('asks the owner once by report, naming the place and never its number', async () => {
    const { store, reports, dispatch, lookup } = await setup();
    await dispatch(errand(store), lookup);
    const ask = store.queued.find((f) => f.kind === 'ask_owner');
    if (!ask) throw new Error('no ask');

    await dispatch(errand(store), ask);

    expect(reports).toEqual([
      {
        userId: 'user_1',
        source: 'errand',
        sourceId: ask.idemKey,
        headline:
          'For "a dental cleaning": want me to call Bright Smiles? Tell me next time we talk.',
        needsYou: true,
      },
    ]);
    expect(reports[0]?.headline).not.toMatch(/\d{3}/);
  });

  it('sends nothing for a question answered on the call, even with a newer one open', async () => {
    const { store, reports, dispatch, lookup } = await setup();
    await dispatch(errand(store), lookup);
    const ask = store.queued.find((f) => f.kind === 'ask_owner');
    const pending = errand(store).pending;
    if (!ask || !pending) throw new Error('no ask');
    // A no moves on to the next place, whose lookup opens a new question.
    await applySignal(store, 'err_1', { type: 'owner_declined', questionId: pending.id }, NOW);
    const next = store.queued.filter((f) => f.kind === 'lookup_line_type').at(-1);
    if (!next) throw new Error('no second lookup');
    await dispatch(errand(store), next);
    expect(errand(store).pending?.action.placeIds).toEqual(['place_2']);

    await dispatch(errand(store), ask);

    expect(reports).toEqual([]);
  });

  it('tells the owner when an errand fails or is stopped, asking only on a failure', async () => {
    const { store, reports, dispatch } = await setup();
    const notice = (about: 'failed' | 'cancelled', reason?: string): Effect => ({
      kind: 'notify_owner',
      about,
      ...(reason ? { reason } : {}),
      idemKey: `err_1:notify:${about}:1`,
      retry: RETRY_POLICY.notify_owner,
    });

    await dispatch(errand(store), notice('failed', 'no place could book it'));
    await dispatch(errand(store), notice('cancelled'));

    expect(reports.map((r) => [r.headline, r.needsYou])).toEqual([
      ['I couldn\'t get "a dental cleaning" done: no place could book it.', true],
      ['I stopped "a dental cleaning". I won\'t call anyone about it.', false],
    ]);
  });

  it('gives the place, its number and the code when a booking the owner turned down still stands', async () => {
    const { store, reports, dispatch } = await setup();
    await dispatch(errand(store), {
      kind: 'notify_owner',
      about: 'booking_stands',
      placeId: 'place_1',
      phone: '+15550100101',
      confirmation: 'BX-7731',
      idemKey: 'err_1:notify:booking_stands:place_1:1',
      retry: RETRY_POLICY.notify_owner,
    });

    expect(reports[0]?.needsYou).toBe(true);
    expect(reports[0]?.headline).toMatch(/still has "a dental cleaning" booked/);
    expect(reports[0]?.headline).toContain('+15550100101, confirmation BX-7731');
  });

  it('refuses every outward effect as never sent', async () => {
    const { store, dispatch } = await setup();
    const call: Effect = {
      kind: 'call',
      placeId: 'place_1',
      purpose: 'ask',
      approval: { verb: 'call', placeIds: ['place_1'] },
      idemKey: 'err_1:call:place_1:1',
      retry: RETRY_POLICY.call,
    };

    await expect(dispatch(errand(store), call)).rejects.toMatchObject({ neverSent: true });
  });
});
