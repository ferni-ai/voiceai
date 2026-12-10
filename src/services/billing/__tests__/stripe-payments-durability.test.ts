/**
 * AD-02 durability & idempotency tests:
 * - Cold-start cache-miss Firestore hydration for tip-jar & value-capture
 * - Idempotent replays of already-completed tips, value-capture events, and webhooks
 * - Non-monthly Ferni Fund contributions preserving boolean `isMonthlyGardener`
 * - Monthly Ferni Fund contributions setting `isMonthlyGardener: true`
 * - Transactional `stripePaymentId` idempotency under concurrent & replayed deliveries
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Doc = Record<string, unknown>;
interface IncrementSentinel {
  readonly __inc: number;
  isEqual(other: unknown): boolean;
}
interface TsSentinel {
  readonly __ts: true;
  isEqual(other: unknown): boolean;
}

const isInc = (v: unknown): v is IncrementSentinel =>
  typeof v === 'object' && v !== null && '__inc' in v;
const isTs = (v: unknown): v is TsSentinel => typeof v === 'object' && v !== null && '__ts' in v;

const state = vi.hoisted(() => ({
  docs: new Map<string, Doc>(),
  writes: [] as Array<{ path: string; data: Doc }>,
  profiles: new Map<string, Doc>(),
  txCalls: 0,
  txLock: Promise.resolve(),
  failNextReadPath: null as string | null,
}));

function applyFields(base: Doc, data: Doc): Doc {
  const out: Doc = { ...base };
  for (const [k, v] of Object.entries(data)) {
    if (isInc(v)) {
      // Mirrors Firestore: FieldValue.increment(n) overwrites non-numeric fields (e.g. boolean -> n).
      const prev = out[k];
      out[k] = typeof prev === 'number' ? prev + v.__inc : v.__inc;
    } else if (isTs(v)) {
      out[k] = 'SERVER_TIMESTAMP';
    } else if (v !== undefined) {
      out[k] = structuredClone(v);
    }
  }
  return out;
}

function makeFakeDb() {
  const makeRef = (path: string) => ({
    path,
    id: path.split('/').pop() ?? '',
    collection: (name: string) => makeCol(`${path}/${name}`),
    get: async () => {
      if (state.failNextReadPath === path) {
        state.failNextReadPath = null;
        throw new Error('simulated transient read error');
      }
      const data = state.docs.get(path);
      return {
        id: path.split('/').pop() ?? '',
        exists: data !== undefined,
        data: () => (data ? structuredClone(data) : undefined),
      };
    },
    set: async (data: Doc, opts?: { merge?: boolean }) => {
      state.writes.push({ path, data: { ...data } });
      const base = opts?.merge ? (state.docs.get(path) ?? {}) : {};
      state.docs.set(path, applyFields(base, data));
    },
    delete: async () => {
      state.docs.delete(path);
    },
  });
  const makeCol = (name: string) => ({
    doc: (id: string) => makeRef(`${name}/${id}`),
  });
  const batch = () => {
    const ops: Array<() => Promise<void>> = [];
    return {
      set: (ref: ReturnType<typeof makeRef>, data: Doc, opts?: { merge?: boolean }) =>
        void ops.push(() => ref.set(data, opts)),
      commit: async () => {
        for (const op of ops) await op();
      },
    };
  };
  const runTransaction = async <T>(
    fn: (tx: {
      get: (ref: ReturnType<typeof makeRef>) => ReturnType<ReturnType<typeof makeRef>['get']>;
      set: (ref: ReturnType<typeof makeRef>, data: Doc, opts?: { merge?: boolean }) => void;
    }) => Promise<T>
  ): Promise<T> => {
    state.txCalls++;
    const run = async (): Promise<T> => {
      const pending: Array<() => Promise<void>> = [];
      const res = await fn({
        get: (ref) => ref.get(),
        set: (ref, data, opts) => void pending.push(() => ref.set(data, opts)),
      });
      for (const write of pending) await write();
      return res;
    };
    const next = state.txLock.then(run, run);
    state.txLock = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  };
  return { collection: makeCol, doc: makeRef, batch, runTransaction };
}

const fakeDb = makeFakeDb();

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: vi.fn(() => fakeDb),
  FieldValue: {
    increment: (n: number): IncrementSentinel => ({
      __inc: n,
      isEqual: (o) => isInc(o) && o.__inc === n,
    }),
    serverTimestamp: (): TsSentinel => ({
      __ts: true,
      isEqual: (o) => isTs(o),
    }),
  },
}));

vi.mock('@google-cloud/firestore', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Firestore: class {
    constructor() {
      return fakeDb;
    }
  },
}));

vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/firestore-utils.js')>();
  return {
    ...actual,
    getFirestoreDb: () => fakeDb,
  };
});

vi.mock('../../../memory/store-factory.js', () => ({
  getStore: async () => ({
    getOrCreateProfile: async (id: string) => structuredClone(state.profiles.get(id) ?? { id }),
    getProfile: async (id: string) =>
      state.profiles.has(id) ? structuredClone(state.profiles.get(id)) : null,
    saveProfile: async (p: Doc & { id: string }) =>
      void state.profiles.set(p.id, structuredClone(p)),
  }),
}));

beforeEach(() => {
  state.docs.clear();
  state.writes.length = 0;
  state.profiles.clear();
  state.txCalls = 0;
  state.txLock = Promise.resolve();
  state.failNextReadPath = null;
  vi.resetModules();
  vi.stubEnv('PAYWALL', 'on');
});

describe('Stripe webhook cold-start durability & idempotency (AD-02)', () => {
  it('hydrates a pending tip from Firestore on cold-start cache miss and ignores replays', async () => {
    const userId = 'tip-cold-user';
    const { tipJar: instanceA } = await import('../../monetization/tip-jar.js');
    const created = await instanceA.create({ userId, amountCents: 500, message: 'Thank you!' });

    // Cold-start instance B (empty tipCache & empty persistence store cache)
    vi.resetModules();
    const { handlePaymentSucceeded } = await import('../stripe-payments.js');
    const { tipJar: instanceB } = await import('../../monetization/tip-jar.js');

    const intent = {
      id: 'pi_tip_cold_1',
      amount: 500,
      metadata: { ferni_user_id: userId, payment_type: 'tip', tip_id: created.id },
    };
    await handlePaymentSucceeded(intent);

    expect(instanceB.getStats()).toMatchObject({ tipCount: 1, totalTipsCents: 500 });
    expect(state.profiles.get(userId)?.monetization).toMatchObject({
      tipCount: 1,
      totalTipsCents: 500,
    });

    // Cold-start instance C replay: webhook and direct tipJar.complete are both idempotent
    vi.resetModules();
    const { handlePaymentSucceeded: replayWebhook } = await import('../stripe-payments.js');
    const { tipJar: instanceC } = await import('../../monetization/tip-jar.js');
    const writesBeforeReplay = state.writes.length;

    await replayWebhook(intent);
    const replayedTip = await instanceC.complete(created.id, intent.id, userId);

    expect(replayedTip.status).toBe('completed');
    expect(instanceC.getStats()).toMatchObject({ tipCount: 0, totalTipsCents: 0 });
    expect(state.writes.length).toBe(writesBeforeReplay);
    expect(state.profiles.get(userId)?.monetization).toMatchObject({
      tipCount: 1,
      totalTipsCents: 500,
    });
  });

  it('hydrates a detected value event from Firestore on cold-start cache miss and ignores replays', async () => {
    const userId = 'val-cold-user';
    const { valueCapture: instanceA } = await import('../../monetization/value-capture.js');
    const detected = await instanceA.detect({
      userId,
      message: 'I negotiated a $10,000 raise!',
      conversationId: 'conv-cold',
    });
    expect(detected).not.toBeNull();

    // Cold-start instance B receives Stripe webhook
    vi.resetModules();
    const { handlePaymentSucceeded } = await import('../stripe-payments.js');
    const { valueCapture: instanceB } = await import('../../monetization/value-capture.js');

    const intent = {
      id: 'pi_val_cold_1',
      amount: 2500,
      metadata: { ferni_user_id: userId, payment_type: 'value_capture', event_id: detected!.id },
    };
    await handlePaymentSucceeded(intent);

    expect(instanceB.getStats()).toMatchObject({
      contributionCount: 1,
      totalValueCapturedCents: 2500,
    });
    expect(state.profiles.get(userId)?.monetization).toMatchObject({
      valueEventCount: 1,
      totalValueContributionsCents: 2500,
    });

    // Cold-start instance C replay: no duplicate writes or stats increments
    vi.resetModules();
    const { handlePaymentSucceeded: replayWebhook } = await import('../stripe-payments.js');
    const { valueCapture: instanceC } = await import('../../monetization/value-capture.js');
    const writesBeforeReplay = state.writes.length;

    await replayWebhook(intent);
    const replayed = await instanceC.recordContribution({
      eventId: detected!.id,
      amountCents: 2500,
      stripePaymentId: intent.id,
      userId,
    });

    expect(replayed.contributed).toBe(true);
    expect(instanceC.getStats()).toMatchObject({
      contributionCount: 0,
      totalValueCapturedCents: 0,
    });
    expect(state.writes.length).toBe(writesBeforeReplay);
  });

  it('preserves boolean isMonthlyGardener: true on non-monthly contributions and sets true on monthly', async () => {
    const userId = 'gardener-bool-user';
    const { contributeToFund } = await import('../../monetization/ferni-fund.js');

    // 1. Monthly contribution sets boolean true
    await contributeToFund({
      userId,
      amountCents: 1000,
      isRecurring: true,
      recurringFrequency: 'monthly',
      stripePaymentId: 'pi_monthly_1',
    });
    expect(state.docs.get(`user_gardens/${userId}`)?.isMonthlyGardener).toBe(true);

    // 2. Non-monthly Stripe contribution must omit isMonthlyGardener (never FieldValue.increment(0))
    const writesBefore = state.writes.length;
    await contributeToFund({
      userId,
      amountCents: 500,
      isRecurring: false,
      stripePaymentId: 'pi_onetime_1',
    });
    const oneTimeUserWrites = state.writes
      .slice(writesBefore)
      .filter((w) => w.path === `user_gardens/${userId}`);
    expect(oneTimeUserWrites).toHaveLength(1);
    expect('isMonthlyGardener' in oneTimeUserWrites[0].data).toBe(false);
    expect(state.docs.get(`user_gardens/${userId}`)?.isMonthlyGardener).toBe(true);
    expect(state.docs.get(`user_gardens/${userId}`)?.totalSeeds).toBe(15);

    // 3. Non-monthly non-Stripe contribution also omits isMonthlyGardener
    await contributeToFund({ userId, amountCents: 200, isRecurring: false });
    expect(state.docs.get(`user_gardens/${userId}`)?.isMonthlyGardener).toBe(true);
    expect(state.docs.get(`user_gardens/${userId}`)?.totalSeeds).toBe(17);
  });

  it('prevents double-crediting under concurrent & cross-instance replayed stripePaymentId', async () => {
    const userId = 'fund-idem-user';
    const { contributeToFund, getFundStatus } = await import('../../monetization/ferni-fund.js');

    // Concurrent calls on the same instance with identical stripePaymentId
    const [a, b] = await Promise.all([
      contributeToFund({ userId, amountCents: 1000, stripePaymentId: 'pi_fund_dup' }),
      contributeToFund({ userId, amountCents: 1000, stripePaymentId: 'pi_fund_dup' }),
    ]);
    expect(a.id).toBe(b.id);
    expect(getFundStatus().totalContributedCents).toBe(1000);
    expect(state.docs.get(`user_gardens/${userId}`)?.totalSeeds).toBe(10);

    // Cold-start instance B receives replay of the same stripePaymentId
    vi.resetModules();
    const { contributeToFund: contributeB, getFundStatus: statusB } =
      await import('../../monetization/ferni-fund.js');
    const replayed = await contributeB({
      userId,
      amountCents: 1000,
      stripePaymentId: 'pi_fund_dup',
    });

    expect(replayed.id).toBe(a.id);
    expect(statusB().totalContributedCents).toBe(0);
    expect(state.docs.get(`user_gardens/${userId}`)?.totalSeeds).toBe(10);
  });

  it('deduplicates concurrent handlePaymentSucceeded deliveries and retries cleanly after failure', async () => {
    const userId = 'webhook-concurrent-user';
    const { handlePaymentSucceeded } = await import('../stripe-payments.js');

    const fundIntent = {
      id: 'pi_webhook_fund_1',
      amount: 1500,
      metadata: { ferni_user_id: userId, payment_type: 'ferni_fund', is_recurring: 'true' },
    };
    await Promise.all([handlePaymentSucceeded(fundIntent), handlePaymentSucceeded(fundIntent)]);

    expect(state.docs.get(`user_gardens/${userId}`)?.totalSeeds).toBe(15);
    expect(state.docs.get(`user_gardens/${userId}`)?.isMonthlyGardener).toBe(true);
    expect(state.profiles.get(userId)?.monetization).toMatchObject({
      fundContributionCount: 1,
      totalFundContributionsCents: 1500,
    });

    // If a tip is missing on first delivery, claim is released so retry succeeds once tip exists
    const tipIntent = {
      id: 'pi_webhook_retry_1',
      amount: 300,
      metadata: { ferni_user_id: userId, payment_type: 'tip', tip_id: 'tip_later' },
    };
    await expect(handlePaymentSucceeded(tipIntent)).rejects.toThrow('Tip not found');
    expect(state.docs.get('processed_stripe_webhooks/pi_webhook_retry_1')?.status).toBe('failed');
    const failedMonetization = state.profiles.get(userId)?.monetization as
      { tipCount?: number; totalTipsCents?: number; recordedPaymentIds?: string[] } | undefined;
    expect(failedMonetization?.tipCount ?? 0).toBe(0);
    expect(failedMonetization?.totalTipsCents ?? 0).toBe(0);
    expect(failedMonetization?.recordedPaymentIds ?? []).not.toContain('pi_webhook_retry_1');

    state.docs.set(`bogle_users/${userId}/monetization_tips/data`, {
      tips: [
        {
          id: 'tip_later',
          amountCents: 300,
          status: 'pending',
          createdAt: new Date().toISOString(),
        },
      ],
      totalTipsCents: 0,
      tipCount: 0,
    });
    await handlePaymentSucceeded(tipIntent);
    expect(state.docs.get('processed_stripe_webhooks/pi_webhook_retry_1')?.status).toBe(
      'completed'
    );
    const retriedMonetization = state.profiles.get(userId)?.monetization as
      { tipCount?: number; totalTipsCents?: number; recordedPaymentIds?: string[] } | undefined;
    expect(retriedMonetization).toMatchObject({
      tipCount: 1,
      totalTipsCents: 300,
    });
    expect(retriedMonetization?.recordedPaymentIds).toContain('pi_webhook_retry_1');
  });
});
