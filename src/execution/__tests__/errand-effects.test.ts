import { beforeEach, describe, expect, it, vi } from 'vitest';

// The gate reads the owner's account through live-safety.ts: a recent crisis, the background
// minor hold and the user record (a missing record counts as erasing). Those sources are faked
// here; the reader rules stay real. Ids in `records.users` have a record, none marked erasing.
const records = vi.hoisted(() => ({ users: new Set<string>() }));
vi.mock('../../services/human-transfer/crisis-signals.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/human-transfer/crisis-signals.js')>()),
  hadCrisisWithin: vi.fn(async () => false),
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
        get: async () => ({ exists: records.users.has(id), data: () => ({}) }),
      }),
    }),
  }),
}));

import { UnifiedActionGate } from '../../services/actions/action-gate.js';
import type { ActionSafetyState } from '../../services/actions/index.js';
import {
  RETRY_POLICY,
  type Approval,
  type Claim,
  type Effect,
  type EffectOutbox,
  type Errand,
  type ErrandEvent,
  type ErrandStore,
  type OutboxEffect,
} from '../../services/errands/index.js';
import { DurableWorkflowRunner } from '../durable-runner.js';
import { runDurableErrandTick } from '../errand-effects.js';
import { AIWorkflowStore, InMemoryExecutionStore } from '../workflow-store.js';

const NOW = new Date('2026-12-21T18:00:00.000Z');
const CALL: Approval = { verb: 'call', placeIds: ['place_1'] };
const SPOKEN: Approval = {
  ...CALL,
  confirmedBy: { questionId: 'err_1:ask:call:place_1:1', method: 'spoken_yes', at: 't0' },
};
const GATE_ON = { UNIFIED_ACTION_GATE: 'on' };
const OWNER_OK = async (): Promise<ActionSafetyState> => ({});

function makeErrand(over: Partial<Errand> = {}): Errand {
  return {
    id: 'err_1',
    userId: 'user_1',
    kind: 'appointment',
    goal: 'Book a dental cleaning',
    zone: 'America/New_York',
    constraints: { prefs: [] },
    state: 'acting',
    step: 'call:place_1',
    stepVersion: 1,
    revision: 2,
    nextWakeAt: NOW.toISOString(),
    candidates: [
      {
        placeId: 'place_1',
        name: 'Bright Dental',
        phone: '+15555550100',
        why: 'High rating',
        status: 'calling',
        attempts: 1,
        approval: CALL,
        due: NOW.toISOString(),
      },
    ],
    pending: null,
    queue: [],
    asks: 1,
    approvals: [SPOKEN],
    createdAt: '2026-12-21T17:00:00.000Z',
    updatedAt: '2026-12-21T17:30:00.000Z',
    env: 'test',
    ...over,
  };
}

const callEffect: Effect = {
  kind: 'call',
  placeId: 'place_1',
  purpose: 'ask',
  approval: CALL,
  idemKey: 'err_1:call:1',
  retry: RETRY_POLICY.call,
};
const lease = { userId: 'user_1', errandId: 'err_1', idemKey: callEffect.idemKey, leaseId: 'l1' };
const outboxRow: OutboxEffect = {
  idemKey: callEffect.idemKey,
  userId: 'user_1',
  errandId: 'err_1',
  kind: callEffect.kind,
  effect: callEffect,
  status: 'running',
  attempts: 1,
  notBefore: NOW.toISOString(),
  leaseUntil: new Date(NOW.getTime() + 60_000).toISOString(),
  leaseId: 'l1',
  providerRef: null,
  updatedAt: NOW.toISOString(),
};
const claimed: Claim = { type: 'claimed', lease, effect: outboxRow, recovered: false };

function makeStore(errand: Errand | null, due: Errand[] = []) {
  const saved: Array<{
    next: Errand;
    events?: readonly ErrandEvent[];
    effects?: readonly Effect[];
  }> = [];
  const store: ErrandStore = {
    create: vi.fn(async () => errand ?? makeErrand()),
    get: vi.fn(async () => errand),
    open: vi.fn(async () => (errand ? [errand] : [])),
    due: vi.fn(async () => due),
    save: vi.fn(async (next, _rev, events, effects) => {
      saved.push({ next, events, effects });
      return true;
    }),
    events: vi.fn(async () => []),
  };
  return { store, saved };
}

function makeOutbox(claims: Claim[]) {
  const queue = [...claims];
  const outbox = {
    claimEffect: vi.fn(async () => queue.shift() ?? { type: 'none' as const }),
    recordProviderRef: vi.fn(async () => true),
    completeEffect: vi.fn(async () => true),
    failEffect: vi.fn(async () => true),
  } satisfies EffectOutbox;
  return outbox;
}

/** One tick over a single claimed call; returns what was sent and how the outbox was told. */
async function tickOnce(opts: {
  errand?: Errand;
  resolveSafety: ((userId: string) => Promise<ActionSafetyState>) | null;
  env?: Record<string, string>;
}) {
  const { store } = makeStore(opts.errand ?? makeErrand());
  const outbox = makeOutbox([claimed]);
  const dispatch = vi.fn(async () => ({ providerRef: 'CA_ref_1' }));
  const summary = await runDurableErrandTick({
    store,
    outbox,
    dispatch,
    resolveSafety: opts.resolveSafety,
    gate: new UnifiedActionGate({ now: () => NOW.getTime() }),
    now: () => NOW,
    env: opts.env ?? GATE_ON,
  });
  return { summary, dispatch, outbox };
}

const refusedWith = (outbox: ReturnType<typeof makeOutbox>, reason: string): void =>
  expect(outbox.failEffect).toHaveBeenCalledWith(lease, reason, NOW, { neverSent: true });

describe('errand effects: the one executor', () => {
  beforeEach(() => {
    records.users.clear();
    records.users.add('user_1');
  });

  it('sends a call bound to a spoken yes when the gate is on and safety reads clean', async () => {
    const { summary, dispatch, outbox } = await tickOnce({ resolveSafety: OWNER_OK });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(summary.effects).toMatchObject({ claimed: 1, completed: 1, blocked: 0, failed: 0 });
    expect(outbox.recordProviderRef).toHaveBeenCalledWith(lease, 'CA_ref_1', NOW, 60_000);
    expect(outbox.completeEffect).toHaveBeenCalledWith(lease, 'CA_ref_1', NOW);
    expect(outbox.failEffect).not.toHaveBeenCalled();
  });

  it('refuses every outward effect when no safety resolver is given', async () => {
    const { dispatch, outbox } = await tickOnce({ resolveSafety: null });
    expect(dispatch).not.toHaveBeenCalled();
    refusedWith(outbox, 'safety_unresolved');
  });

  it('refuses when the safety read throws', async () => {
    const { dispatch, outbox } = await tickOnce({
      resolveSafety: async () => {
        throw new Error('store down');
      },
    });
    expect(dispatch).not.toHaveBeenCalled();
    refusedWith(outbox, 'safety_unreadable');
  });

  it('refuses during an active crisis read from the resolver', async () => {
    const { dispatch, outbox } = await tickOnce({
      resolveSafety: async () => ({ activeCrisis: true }),
    });
    expect(dispatch).not.toHaveBeenCalled();
    refusedWith(outbox, 'BLOCKED_ACTIVE_CRISIS');
  });

  it('refuses when the owner has no user record, as an erasure', async () => {
    records.users.clear();
    const { dispatch, outbox } = await tickOnce({ resolveSafety: OWNER_OK });
    expect(dispatch).not.toHaveBeenCalled();
    refusedWith(outbox, 'BLOCKED_ERASING');
  });

  it('never sends while the action gate is off', async () => {
    const { dispatch, outbox } = await tickOnce({ resolveSafety: OWNER_OK, env: {} });
    expect(dispatch).not.toHaveBeenCalled();
    refusedWith(outbox, 'action_gate_disabled');
  });

  it('refuses an approval with no bound yes, or one given by app tap', async () => {
    const tapped: Approval = {
      ...CALL,
      confirmedBy: { questionId: 'q', method: 'app_tap', at: 't0' },
    };
    for (const approval of [CALL, tapped]) {
      const { dispatch, outbox } = await tickOnce({
        errand: makeErrand({ approvals: [approval] }),
        resolveSafety: OWNER_OK,
      });
      expect(dispatch).not.toHaveBeenCalled();
      refusedWith(outbox, 'no_bound_spoken_yes');
    }
  });

  it('refuses when the errand has no matching approval', async () => {
    const { dispatch, outbox } = await tickOnce({
      errand: makeErrand({ approvals: [] }),
      resolveSafety: OWNER_OK,
    });
    expect(dispatch).not.toHaveBeenCalled();
    refusedWith(outbox, 'missing_owner_approval');
  });

  it('fails a needs_provider_check claim without sending again', async () => {
    const { store } = makeStore(makeErrand());
    const outbox = makeOutbox([{ type: 'needs_provider_check', lease, effect: outboxRow }]);
    const dispatch = vi.fn();
    const summary = await runDurableErrandTick({
      store,
      outbox,
      dispatch,
      resolveSafety: OWNER_OK,
      now: () => NOW,
      env: GATE_ON,
    });
    expect(summary.effects.providerChecks).toBe(1);
    expect(dispatch).not.toHaveBeenCalled();
    expect(outbox.failEffect).toHaveBeenCalledWith(lease, 'provider_check_required', NOW, {
      neverSent: false,
    });
  });

  it('wakes a due errand through the durable runner and saves the planned step in one write', async () => {
    const due = makeErrand();
    const { store, saved } = makeStore(due, [due]);
    const persistence = new InMemoryExecutionStore();
    const runner = new DurableWorkflowRunner({ workflowStore: new AIWorkflowStore(), persistence });
    const summary = await runDurableErrandTick({
      store,
      outbox: makeOutbox([]),
      dispatch: vi.fn(),
      resolveSafety: null,
      runner,
      now: () => NOW,
    });
    expect(summary.woken).toEqual({ inspected: 1, advanced: 1, conflicts: 0 });
    expect(saved).toHaveLength(1);
    expect(store.save).toHaveBeenCalledWith(
      saved[0]?.next,
      due.revision,
      saved[0]?.events,
      saved[0]?.effects
    );
    expect(saved[0]?.events?.some((e) => e.type === 'signal' && e.signal === 'wake')).toBe(true);
    const runs = await persistence.listUserRuns('user_1');
    expect(runs.map((r) => r.definitionId)).toEqual(['errand-durable-v1']);
  });
});
