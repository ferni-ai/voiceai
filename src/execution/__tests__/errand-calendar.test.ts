import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../services/errands/__tests__/memory-store.js';
import {
  RETRY_POLICY,
  startErrand,
  type Effect,
  type Errand,
} from '../../services/errands/index.js';
import { errandDispatcher } from '../errand-dispatch.js';

const NOW = new Date('2026-10-20T14:00:00.000Z');
const SLOT = '2026-10-22T15:00:00.000Z';
const PLACE = { placeId: 'place_1', name: 'Bright Smiles', phone: '+15550100101', why: 'near' };

const calendar: Effect = {
  kind: 'calendar',
  placeId: 'place_1',
  at: SLOT,
  approval: { verb: 'schedule', placeIds: ['place_1'] },
  idemKey: 'err_1:calendar:place_1',
  retry: RETRY_POLICY.calendar,
};

async function setup(outcome?: Errand['outcome']) {
  const store = memoryStore();
  const started = await startErrand(
    { store, now: () => NOW },
    {
      userId: 'user_1',
      kind: 'appointment',
      goal: 'a dental cleaning',
      zone: 'America/New_York',
      constraints: { prefs: [] },
      env: 'test',
    },
    [PLACE]
  );
  if (!started) throw new Error('not started');
  const e = store.rows.get('err_1');
  if (!e) throw new Error('no errand');
  const addEvent = vi.fn(async () => ({ id: 'evt_7' }));
  const deps = { store, lookupLine: async () => 'landline' as const, report: async () => true };
  return { e: { ...e, ...(outcome ? { outcome } : {}) }, addEvent, deps };
}

describe('errandDispatcher calendar', () => {
  it('adds the booked slot with its confirmation and two reminders', async () => {
    const booked = { status: 'booked', placeId: 'place_1', when: SLOT, confirmation: 'BX-7731' };
    const { e, addEvent, deps } = await setup(booked as Errand['outcome']);
    const dispatch = errandDispatcher({ ...deps, addEvent });

    await expect(dispatch(e, calendar)).resolves.toEqual({ providerRef: 'evt_7' });
    expect(addEvent).toHaveBeenCalledWith('user_1', {
      title: 'a dental cleaning at Bright Smiles',
      description: 'Confirmation: BX-7731',
      startTime: new Date(SLOT),
      durationMinutes: 60,
      reminders: [
        { method: 'popup', minutesBefore: 1440 },
        { method: 'popup', minutesBefore: 60 },
      ],
    });
  });

  it.each([
    ['nothing booked', undefined],
    ['only an offer', { status: 'offered', placeId: 'place_1', when: SLOT }],
    ['a booking at another place', { status: 'booked', placeId: 'place_2', when: SLOT }],
  ])('adds nothing, as never sent, for %s', async (_why, outcome) => {
    const { e, addEvent, deps } = await setup(outcome as Errand['outcome']);
    const dispatch = errandDispatcher({ ...deps, addEvent });

    await expect(dispatch(e, calendar)).rejects.toMatchObject({ neverSent: true });
    expect(addEvent).not.toHaveBeenCalled();
  });

  it('fails as never sent when the calendar saved nothing, or without a calendar', async () => {
    const booked = { status: 'booked', placeId: 'place_1', when: SLOT } as Errand['outcome'];
    const { e, deps } = await setup(booked);

    const saved = errandDispatcher({ ...deps, addEvent: async () => null });
    await expect(saved(e, calendar)).rejects.toMatchObject({
      message: 'errand_calendar_not_saved',
      neverSent: true,
    });
    await expect(errandDispatcher(deps)(e, calendar)).rejects.toMatchObject({ neverSent: true });
  });
});
