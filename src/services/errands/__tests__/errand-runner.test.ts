import { afterEach, describe, expect, it, vi } from 'vitest';
import { UnifiedActionGate } from '../../actions/action-gate.js';
import type { Approval, Effect, Errand, ErrandEvent } from '../errand.js';
import { runErrandEffectCycle, wakeDueErrands } from '../errand-runner.js';
import type { Claim, EffectOutbox, ErrandStore, OutboxEffect } from '../ports.js';
import { RETRY_POLICY } from '../retry-policy.js';

const NOW = new Date('2026-12-21T18:00:00.000Z');
const APPROVAL: Approval = { verb: 'call', placeIds: ['place_1'] };

function makeErrand(overrides: Partial<Errand> = {}): Errand {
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
        approval: APPROVAL,
        due: NOW.toISOString(),
      },
    ],
    pending: null,
    queue: [],
    asks: 1,
    approvals: [APPROVAL],
    createdAt: '2026-12-21T17:00:00.000Z',
    updatedAt: '2026-12-21T17:30:00.000Z',
    env: 'test',
    ...overrides,
  };
}

function makeCallEffect(approval: Approval = APPROVAL): Effect {
  return {
    kind: 'call',
    placeId: 'place_1',
    purpose: 'ask',
    approval,
    idemKey: 'err_1:call:1',
    retry: RETRY_POLICY.call,
  };
}

function makeOutboxEffect(effect: Effect): OutboxEffect {
  return {
    idemKey: effect.idemKey,
    userId: 'user_1',
    errandId: 'err_1',
    kind: effect.kind,
    effect,
    status: 'running',
    attempts: 1,
    notBefore: NOW.toISOString(),
    leaseUntil: new Date(NOW.getTime() + 60_000).toISOString(),
    leaseId: 'lease_1',
    providerRef: null,
    updatedAt: NOW.toISOString(),
  };
}

function makeStore(errand: Errand | null): {
  store: ErrandStore;
  saved: Array<{ next: Errand; events?: readonly ErrandEvent[]; effects?: readonly Effect[] }>;
} {
  const saved: Array<{
    next: Errand;
    events?: readonly ErrandEvent[];
    effects?: readonly Effect[];
  }> = [];
  const store: ErrandStore = {
    create: vi.fn(async () => errand ?? makeErrand()),
    get: vi.fn(async () => errand),
    open: vi.fn(async () => (errand ? [errand] : [])),
    due: vi.fn(async () => (errand ? [errand] : [])),
    save: vi.fn(async (next, _rev, events, effects) => {
      saved.push({ next, events, effects });
      return true;
    }),
    events: vi.fn(async () => []),
  };
  return { store, saved };
}

function makeOutbox(claims: Claim[]): {
  outbox: EffectOutbox;
  recordProviderRef: ReturnType<typeof vi.fn>;
  completeEffect: ReturnType<typeof vi.fn>;
  failEffect: ReturnType<typeof vi.fn>;
} {
  const queue = [...claims];
  const recordProviderRef = vi.fn(async () => true);
  const completeEffect = vi.fn(async () => true);
  const failEffect = vi.fn(async () => true);
  const outbox: EffectOutbox = {
    claimEffect: vi.fn(async () => queue.shift() ?? { type: 'none' as const }),
    recordProviderRef,
    completeEffect,
    failEffect,
  };
  return { outbox, recordProviderRef, completeEffect, failEffect };
}

describe('errand-runner', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('wakes due errands through deterministic step() and persists transitions', async () => {
    const errand = makeErrand();
    const { store, saved } = makeStore(errand);
    const summary = await wakeDueErrands({ store, now: () => NOW });
    expect(summary).toEqual({ inspected: 1, advanced: 1, conflicts: 0 });
    expect(saved).toHaveLength(1);
    expect(saved[0]?.events?.some((e) => e.type === 'signal' && e.signal === 'wake')).toBe(true);
  });

  it('routes approved outward effects through UnifiedActionGate and records providerRef', async () => {
    const errand = makeErrand();
    const effect = makeCallEffect();
    const { store } = makeStore(errand);
    const lease = {
      userId: 'user_1',
      errandId: 'err_1',
      idemKey: effect.idemKey,
      leaseId: 'lease_1',
    };
    const { outbox, recordProviderRef, completeEffect, failEffect } = makeOutbox([
      { type: 'claimed', lease, effect: makeOutboxEffect(effect), recovered: false },
    ]);
    const dispatch = vi.fn(async () => ({ providerRef: 'CA_test_sid_123' }));
    const gate = new UnifiedActionGate({ now: () => NOW.getTime() });

    const summary = await runErrandEffectCycle({
      store,
      outbox,
      dispatch,
      gate,
      resolveSafety: () => ({ speakerVerified: true, actorKind: 'owner' }),
      now: () => NOW,
      env: { UNIFIED_ACTION_GATE: 'on' },
    });

    expect(summary).toEqual({
      claimed: 1,
      completed: 1,
      blocked: 0,
      failed: 0,
      providerChecks: 0,
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(recordProviderRef).toHaveBeenCalledWith(lease, 'CA_test_sid_123', NOW, 60_000);
    expect(completeEffect).toHaveBeenCalledWith(lease, 'CA_test_sid_123', NOW);
    expect(failEffect).not.toHaveBeenCalled();
  });

  it('blocks outward effects fail-closed when active crisis is present on ActionGate', async () => {
    const errand = makeErrand();
    const effect = makeCallEffect();
    const { store } = makeStore(errand);
    const lease = {
      userId: 'user_1',
      errandId: 'err_1',
      idemKey: effect.idemKey,
      leaseId: 'lease_1',
    };
    const { outbox, failEffect } = makeOutbox([
      { type: 'claimed', lease, effect: makeOutboxEffect(effect), recovered: false },
    ]);
    const dispatch = vi.fn(async () => ({ providerRef: 'SHOULD_NEVER_FIRE' }));
    const gate = new UnifiedActionGate({ now: () => NOW.getTime() });

    const summary = await runErrandEffectCycle({
      store,
      outbox,
      dispatch,
      gate,
      resolveSafety: () => ({ speakerVerified: true, actorKind: 'owner', activeCrisis: true }),
      now: () => NOW,
      env: { UNIFIED_ACTION_GATE: 'on' },
    });

    expect(summary.blocked).toBe(1);
    expect(summary.completed).toBe(0);
    expect(dispatch).not.toHaveBeenCalled();
    expect(failEffect).toHaveBeenCalledWith(lease, 'BLOCKED_ACTIVE_CRISIS', NOW, {
      neverSent: true,
    });
  });

  it('blocks outward effects fail-closed when owner approval is missing on the errand', async () => {
    const errand = makeErrand({ approvals: [] });
    const effect = makeCallEffect();
    const { store } = makeStore(errand);
    const lease = {
      userId: 'user_1',
      errandId: 'err_1',
      idemKey: effect.idemKey,
      leaseId: 'lease_1',
    };
    const { outbox, failEffect } = makeOutbox([
      { type: 'claimed', lease, effect: makeOutboxEffect(effect), recovered: false },
    ]);
    const dispatch = vi.fn(async () => ({ providerRef: 'SHOULD_NEVER_FIRE' }));

    const summary = await runErrandEffectCycle({
      store,
      outbox,
      dispatch,
      now: () => NOW,
    });

    expect(summary.blocked).toBe(1);
    expect(dispatch).not.toHaveBeenCalled();
    expect(failEffect).toHaveBeenCalledWith(lease, 'missing_owner_approval', NOW, {
      neverSent: true,
    });
  });

  it('fails closed on needs_provider_check claims without dispatching', async () => {
    const errand = makeErrand();
    const effect = makeCallEffect();
    const { store } = makeStore(errand);
    const lease = {
      userId: 'user_1',
      errandId: 'err_1',
      idemKey: effect.idemKey,
      leaseId: 'lease_1',
    };
    const { outbox, failEffect } = makeOutbox([
      { type: 'needs_provider_check', lease, effect: makeOutboxEffect(effect) },
    ]);
    const dispatch = vi.fn();

    const summary = await runErrandEffectCycle({ store, outbox, dispatch, now: () => NOW });
    expect(summary.providerChecks).toBe(1);
    expect(dispatch).not.toHaveBeenCalled();
    expect(failEffect).toHaveBeenCalledWith(lease, 'provider_check_required', NOW, {
      neverSent: false,
    });
  });
});
