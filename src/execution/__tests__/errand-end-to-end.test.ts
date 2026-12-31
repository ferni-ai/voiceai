import { beforeEach, describe, expect, it, vi } from 'vitest';

// The gate reads the owner's account through live-safety.ts; its sources are faked, its rules real.
const owner = vi.hoisted(() => ({ crisis: false, users: new Set<string>(['user_1']) }));
vi.mock('../../services/safety/recent-crisis.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/safety/recent-crisis.js')>()),
  readRecentCrisis: vi.fn(async () =>
    owner.crisis ? { state: 'crisis', crises: [] } : { state: 'none' }
  ),
}));
vi.mock('../../utils/minor-care-background-hold.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/minor-care-background-hold.js')>()),
  backgroundHeld: vi.fn(async () => false),
}));
vi.mock('../../utils/shared-firestore.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/shared-firestore.js')>()),
  sharedFirestore: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: async () => ({ exists: owner.users.has(id), data: () => ({}) }),
      }),
    }),
  }),
}));

import { UnifiedActionGate } from '../../services/actions/action-gate.js';
import { liveSafetyState } from '../../services/actions/index.js';
import { memoryStore } from '../../services/errands/__tests__/memory-store.js';
import {
  answerErrand,
  openQuestion,
  startErrand,
  type Claim,
  type EffectOutbox,
  type Errand,
} from '../../services/errands/index.js';
import type { OwnerReport } from '../../services/owner-reports/index.js';
import { watchErrandCalls } from '../errand-calls.js';
import { errandDispatcher } from '../errand-dispatch.js';
import { runDurableErrandTick } from '../errand-effects.js';

const NOW = new Date('2026-10-20T14:00:00.000Z'); // Tuesday 10:00 in New York
const SLOT = '2026-10-22T15:00:00.000Z'; // Thursday 11:00 in New York
const PLACE = { placeId: 'place_1', name: 'Bright Smiles', phone: '+15550100101', why: 'near' };

/** The outbox over what the store queued: pending until claimed, then done or failed. */
function memoryOutbox(store: ReturnType<typeof memoryStore>) {
  const status = new Map<string, 'done' | 'failed'>();
  const failed: Array<{ idemKey: string; error: string }> = [];
  const outbox: EffectOutbox = {
    claimEffect: async () => {
      const f = store.queued.find((q) => !status.has(q.idemKey));
      if (!f) return { type: 'none' };
      status.set(f.idemKey, 'done');
      const at = NOW.toISOString();
      const lease = { userId: 'user_1', errandId: 'err_1', idemKey: f.idemKey, leaseId: 'l' };
      const claim: Claim = {
        type: 'claimed',
        lease,
        recovered: false,
        effect: {
          ...{ idemKey: f.idemKey, userId: 'user_1', errandId: 'err_1', kind: f.kind, effect: f },
          ...{ status: 'running', attempts: 1, notBefore: at, updatedAt: at },
          ...{ leaseUntil: at, leaseId: 'l', providerRef: null },
        },
      };
      return claim;
    },
    recordProviderRef: async (lease, ref) => {
      store.refs.set(lease.idemKey, ref);
      return true;
    },
    completeEffect: async () => true,
    failEffect: async (lease, error) => {
      status.set(lease.idemKey, 'failed');
      failed.push({ idemKey: lease.idemKey, error });
      return true;
    },
  };
  return { outbox, failed };
}

const row = (store: ReturnType<typeof memoryStore>): Errand => {
  const e = store.rows.get('err_1');
  if (!e) throw new Error('no errand');
  return e;
};

function world() {
  const store = memoryStore();
  const { outbox, failed } = memoryOutbox(store);
  const reports: OwnerReport[] = [];
  const placeCall = vi.fn(async () => ({ ok: true, callId: 'call_42', status: 'initiating' }));
  const addEvent = vi.fn(async () => ({ id: 'evt_7' }));
  const callResult = vi.fn(
    async (): Promise<{
      status: string;
      objectiveAchieved: boolean;
      booking: { when: string; confirmation?: string; readBack?: boolean };
    }> => ({
      status: 'completed',
      objectiveAchieved: true,
      booking: { when: SLOT, confirmation: 'BX-7731', readBack: true },
    })
  );
  const dispatch = errandDispatcher({
    store,
    lookupLine: async () => 'landline',
    report: async (r) => {
      reports.push(r);
      return true;
    },
    placeCall,
    addEvent,
    now: () => NOW,
  });
  const tick = async () =>
    runDurableErrandTick({
      store,
      outbox,
      dispatch,
      resolveSafety: async (userId) => liveSafetyState(userId, undefined),
      gate: new UnifiedActionGate({ now: () => NOW.getTime() }),
      now: () => NOW,
      env: { UNIFIED_ACTION_GATE: 'on' },
    });
  const yes = async (speakerVerified = true) => {
    const open = await openQuestion(store, 'user_1');
    if (!open) throw new Error('nothing asked');
    return answerErrand({ store, now: () => NOW }, open, 'yes', speakerVerified);
  };
  const start = async () =>
    startErrand(
      { store, now: () => NOW },
      {
        userId: 'user_1',
        kind: 'appointment',
        goal: 'a dental cleaning',
        zone: 'America/New_York',
        constraints: {
          prefs: [],
          window: { from: '2026-10-21T12:00:00.000Z', to: '2026-10-24T21:00:00.000Z' },
        },
        env: 'test',
      },
      [PLACE]
    );
  return { store, failed, reports, placeCall, addEvent, callResult, tick, yes, start };
}

describe('one errand, from the ask to the calendar, through the real gates', () => {
  beforeEach(() => {
    owner.crisis = false;
  });

  it('asks, calls, books on a second yes, and adds the booking to the calendar', async () => {
    const w = world();
    await w.start();

    await w.tick(); // looks the line up, then asks the owner once
    expect(w.reports.map((r) => r.headline)).toEqual([
      'For "a dental cleaning": want me to call Bright Smiles? Tell me next time we talk.',
    ]);
    expect(w.placeCall).not.toHaveBeenCalled();

    await w.yes();
    await w.tick(); // the call goes out through the action gate
    expect(w.placeCall).toHaveBeenCalledTimes(1);
    expect(w.store.refs.get(row(w.store).candidates[0].callKey ?? '')).toBe('call_42');

    // The ask call books nothing: it comes back with a time, which the owner is asked to take.
    w.callResult.mockResolvedValueOnce({
      status: 'completed',
      objectiveAchieved: true,
      booking: { when: SLOT },
    });
    await watchErrandCalls({ store: w.store, readResult: w.callResult, now: () => NOW });
    expect(row(w.store).outcome).toMatchObject({ status: 'offered', when: SLOT });

    await w.tick(); // asks whether to book that time
    await w.yes();
    await w.tick(); // the accept call goes out
    expect(w.placeCall).toHaveBeenCalledTimes(2);
    expect(w.placeCall).toHaveBeenLastCalledWith(
      expect.objectContaining({ purpose: expect.stringMatching(/^Book /) })
    );

    await watchErrandCalls({ store: w.store, readResult: w.callResult, now: () => NOW });
    expect(row(w.store).outcome).toMatchObject({
      status: 'booked',
      when: SLOT,
      confirmation: 'BX-7731',
    });

    await w.tick(); // asks whether to put it on the calendar
    await w.yes();
    await w.tick();
    expect(w.addEvent).toHaveBeenCalledWith(
      'user_1',
      expect.objectContaining({ startTime: new Date(SLOT) })
    );
    expect(w.reports.map((r) => r.headline).join(' ')).not.toMatch(/\+1555/);
  });

  it('places no call on a yes from a speaker it could not verify', async () => {
    const w = world();
    await w.start();
    await w.tick();
    await w.yes(false);
    await w.tick();

    expect(w.placeCall).not.toHaveBeenCalled();
    expect(w.failed.map((f) => f.error)).toContain('no_bound_spoken_yes');
  });

  it('places no call while the owner has a recent crisis', async () => {
    const w = world();
    await w.start();
    await w.tick();
    await w.yes();
    owner.crisis = true;
    await w.tick();

    expect(w.placeCall).not.toHaveBeenCalled();
    expect(w.failed).toHaveLength(1);
  });
});
