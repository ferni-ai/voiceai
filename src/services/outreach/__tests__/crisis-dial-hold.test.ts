/**
 * CRISIS_DIAL_HOLD (#4187): a call confirmed before a crisis line never dials later.
 *
 * The deferred path: the agent writes the deferral (deferCall) and notes the call's risk
 * (crisis-call-risk.ts); the server's dial job (executeDueDeferredCalls) places what is still
 * pending. The background path: executeCall dials at once in the agent. Real deferral, dial job,
 * risk notes and executor; only the store, the dialers and the result capture are stubbed. All
 * names and numbers are fictional.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore, type Row } from '../../scheduling/__tests__/fake-firestore.js';

const logged = vi.hoisted(() => [] as Array<[Record<string, unknown>, string]>);
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const keep = (fields: Record<string, unknown>, message: string) => logged.push([fields, message]);
  const logger = { debug: () => undefined, info: keep, warn: keep, error: keep };
  return { ...actual, createLogger: () => ({ ...logger, child: () => logger }) };
});

let rows: Row[] = [];
/** Fails this many store reads of a user's pending calls before answering. */
let failReads = 0;
/** Each deferral write lands this many ms after it starts (0: at once). */
let slowWriteMs = 0;
/** Each cancel transaction lands this many ms after it starts (0: at once). */
let slowTxMs = 0;
/** Fails this many store transactions before one runs. */
let failTx = 0;
/** Every delete of a deferral fails. */
let failDelete = false;
/** Fails this many deferral writes (set) before one lands. */
let failSets = 0;
/** Runs once the cancel's query has read, before its transaction: what lands in between. */
let afterQuery: (() => void) | undefined;
/** The fake, plus where() on a user's own collection (the cancel's query). */
const db = () => {
  const base = fakeFirestore(rows);
  const userDoc = base.collection().doc;
  return {
    ...base,
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
      if (slowTxMs)
        await new Promise((resolve) => {
          setTimeout(resolve, slowTxMs);
        });
      if (failTx > 0 && failTx--) throw new Error('ABORTED');
      return base.runTransaction(fn);
    },
    collection: () => ({
      doc: (uid: string) => {
        const user = userDoc(uid);
        return {
          ...user,
          collection: (c: string) => ({
            ...user.collection(c),
            doc: (id: string) => {
              const doc = user.collection(c).doc(id);
              const write = doc.set;
              doc.set = async (data: Record<string, unknown>) => {
                if (failSets > 0 && failSets--) throw new Error('UNAVAILABLE');
                if (slowWriteMs)
                  await new Promise((resolve) => {
                    setTimeout(resolve, slowWriteMs);
                  });
                return write(data);
              };
              const remove = async () => {
                if (failDelete) throw new Error('UNAVAILABLE');
                rows = rows.filter((r) => !(r.collection === c && r.id === id && r.userId === uid));
              };
              return Object.assign(doc, { id, delete: remove });
            },
            where: (f: string, op: string, v: unknown) => ({
              get: async () => {
                if (failReads > 0 && failReads--) throw new Error('UNAVAILABLE');
                const snap = await base.collectionGroup(c).where(f, op, v).get();
                const docs = snap.docs.filter((d) => d.ref.parent.parent.id === uid);
                afterQuery?.();
                return { docs };
              },
            }),
          }),
        };
      },
    }),
  };
};
vi.mock('../../superhuman/firestore-utils.js', () => ({ getFirestoreDb: () => db() }));
vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/firestore-utils.js')>()),
  getFirestoreDb: () => db(),
}));
vi.mock('../user-contact.js', () => ({ getUserContactInfo: async () => ({}) }));
const initiateCall = vi.hoisted(() => vi.fn(async (_request?: object) => 'call_rang'));
vi.mock('../on-behalf-call-orchestrator.js', () => ({
  getOnBehalfCallOrchestrator: () => ({ initiateCall }),
}));
vi.mock('../../../memory/profile-store.js', () => ({
  getProfileStore: async () => ({ getProfile: async () => null }),
}));
const makeCall = vi.hoisted(() => vi.fn(async () => ({ success: true, status: 'completed' })));
vi.mock('../../voice/conversational-call-service.js', () => ({
  makeConversationalCall: makeCall,
  isConversationalCallingConfigured: () => ({ configured: true }),
}));
const captured = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../../background-agents/unified-result-capture.js', () => ({
  captureBackgroundResult: captured,
}));

const { deferCall, executeDueDeferredCalls } = await import('../deferred-calls.js');
const { watchDeferral } = await import('../crisis-dial-hold.js');
const { executeCall } = await import('../../background-agents/executors/call-executor.js');
const { noteCrisisRisk, resetCrisisCallRisk } = await import('../../safety/crisis-call-risk.js');

const NOW = new Date('2026-11-19T15:00:00Z');
const DUE = new Date('2026-11-19T16:00:00Z');
const AFTER = new Date('2026-11-19T16:01:00Z');
const decision = { allowed: false, at: DUE, timezone: 'America/Denver', source: 'phone' };

let n = 0;
/** An on-behalf call confirmed on `origin` ('' = a call that knew no call id). */
const heldOn = (origin: string) => ({
  kind: 'on_behalf' as const,
  request: {
    contactQuery: 'my aunt',
    resolvedContact: { name: 'Aunt Pat', phone: '+13035550142' },
    purpose: 'say happy birthday',
    objective: 'deliver_message',
    callType: 'personal',
    originalSessionId: origin,
    userId: 'u-4187',
    userTimezone: 'America/Denver',
    userName: 'Sam',
    recordingConsent: false,
  },
});
const deferAs = (userId: string, origin: string, at = DUE) =>
  deferCall(userId, heldOn(origin) as never, { ...decision, at } as never);
const defer = (origin: string, at = DUE) => deferAs('u-4187', origin, at);
const HOUR = 3600_000;
const later = (hours: number) => new Date(NOW.getTime() + hours * HOUR);
/** The deferral `origin`'s call made. */
const deferralOf = (origin: string) =>
  deferred().find(
    (r) => (r.data.request as { originalSessionId?: string }).originalSessionId === origin
  )?.data;
const deferred = () => rows.filter((r) => r.collection === 'deferred_calls');
const lines = (outcome: string) =>
  logged.filter(([f, m]) => m === 'CRISIS_DIAL_HOLD' && f.outcome === outcome).map(([f]) => f);
/** Until the cancel, which never blocks the turn, has written. */
const settled = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 10);
  });
/** The one deferral a row wrote. */
const onlyDeferral = (): Record<string, unknown> => {
  const [row, ...more] = deferred();
  if (!row || more.length) throw new Error(`expected one deferral, found ${deferred().length}`);
  return row.data;
};

const ON = () => vi.stubEnv('CRISIS_DIAL_HOLD', 'on');

/** The fake store, empty and with every failure switch off. */
const resetStore = () => {
  rows = [];
  failReads = 0;
  slowWriteMs = 0;
  slowTxMs = 0;
  failTx = 0;
  failDelete = false;
  failSets = 0;
  afterQuery = undefined;
};

/**
 * The module's watch table outlives a row, and every row starts its clock at NOW again, so a watch
 * one row leaves running past NOW refuses deferrals in the rows after it (#4688). After each row:
 * 30 days on, past every watch's time and late window, a new deferral is watched only once all the
 * others are let go (asserted), and risk on it lets it go too, so the next row starts empty.
 */
const emptyWatches = async (): Promise<void> => {
  resetStore();
  ON();
  vi.setSystemTime(later(30 * 24));
  await expect(defer('call-empty-watches', later(30 * 24 + 1))).resolves.toBeDefined();
  noteCrisisRisk('call-empty-watches');
  await settled();
  resetCrisisCallRisk();
};

beforeEach(() => {
  resetStore();
  logged.length = 0;
  resetCrisisCallRisk();
  initiateCall.mockClear();
  makeCall.mockClear();
  captured.mockClear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(async () => {
  await emptyWatches();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('CRISIS_DIAL_HOLD: a deferred call (recipient hours)', () => {
  it('a crisis on its call after it was deferred: cancelled as a user cancel is, 0 dials', async () => {
    ON();
    const call = `call-${++n}`;
    await defer(call);
    noteCrisisRisk(call);
    await settled();
    expect(deferred()[0]?.data).toMatchObject({ status: 'cancelled' });
    expect(Object.keys(onlyDeferral())).not.toContain('reason');
    vi.setSystemTime(AFTER);
    expect(await executeDueDeferredCalls()).toMatchObject({ due: 0, placed: 0 });
    expect(initiateCall).not.toHaveBeenCalled();
    expect(lines('crisis_hold_at_dial')).toEqual([
      { outcome: 'crisis_hold_at_dial', at: 'deferred', cancelled: 1 },
    ]);
  });

  it('the risk note returns before the cancel writes: the turn never waits on it', async () => {
    ON();
    const call = `call-${++n}`;
    await defer(call);
    noteCrisisRisk(call);
    expect(deferred()[0]?.data.status).toBe('pending'); // nothing written yet, nothing awaited
    await settled();
    expect(deferred()[0]?.data.status).toBe('cancelled');
  });

  it("the cancel writes only a user cancel's status and time: nothing of the line, no reason", async () => {
    ON();
    const call = `call-${++n}`;
    await defer(call);
    const before = structuredClone(onlyDeferral());
    noteCrisisRisk(call);
    await settled();
    const { status, cancelledAt, ...rest } = onlyDeferral();
    expect({ status, cancelledAt }).toEqual({
      status: 'cancelled',
      cancelledAt: NOW.toISOString(),
    });
    const { status: _was, ...unchanged } = before;
    expect(rest).toEqual(unchanged);
  });

  it('the control, no crisis: the same deferral dials once', async () => {
    ON();
    await defer(`call-${++n}`);
    vi.setSystemTime(AFTER);
    expect(await executeDueDeferredCalls()).toMatchObject({ due: 1, placed: 1 });
    expect(initiateCall).toHaveBeenCalledTimes(1);
  });

  it('a crisis on another call cancels nothing of this one', async () => {
    ON();
    const mine = `call-${++n}`;
    const other = `call-${++n}`;
    await defer(mine);
    await defer(other);
    noteCrisisRisk(other);
    await settled();
    const byOrigin = (o: string) =>
      deferred().find(
        (r) => (r.data.request as { originalSessionId: string }).originalSessionId === o
      );
    expect(byOrigin(mine)?.data.status).toBe('pending');
    expect(byOrigin(other)?.data.status).toBe('cancelled');
  });

  it('a deferral its call would make after the risk is refused: nothing written, nothing rings', async () => {
    ON();
    const call = `call-${++n}`;
    noteCrisisRisk(call);
    await expect(defer(call)).rejects.toThrow('Call not placed');
    expect(deferred()).toHaveLength(0);
    expect(lines('crisis_hold_at_dial')).toEqual([{ outcome: 'crisis_hold_at_dial', at: 'defer' }]);
  });

  it('no originating call: never dialed, back to pending, never deleted', async () => {
    ON();
    await defer('');
    vi.setSystemTime(AFTER);
    expect(await executeDueDeferredCalls()).toMatchObject({ placed: 0 });
    expect(initiateCall).not.toHaveBeenCalled();
    expect(deferred()).toHaveLength(1);
    expect(deferred()[0]?.data.status).toBe('pending');
    expect(lines('no_origin_call')).toEqual([{ outcome: 'no_origin_call', at: 'dial' }]);
  });

  it('scheduled 8 h out, risk noted 7 h in: still watched, cancelled at the risk, 0 dials', async () => {
    ON();
    const call = `call-${++n}`;
    await defer(call, later(8));
    vi.setSystemTime(later(7));
    const other = `call-${++n}`;
    await defer(other, later(8)); // a later deferral lets go of calls past their time
    noteCrisisRisk(call);
    await settled();
    expect(deferralOf(call)?.status).toBe('cancelled'); // by the watch, before any dial job
    vi.setSystemTime(new Date(later(8).getTime() + 60_000));
    await executeDueDeferredCalls();
    expect(initiateCall).toHaveBeenCalledTimes(1); // the other call only
    expect([deferralOf(call)?.status, deferralOf(other)?.status]).toEqual(['cancelled', 'placed']);
  });

  it('a failed cancel write is retried once, logs counts only, and never throws', async () => {
    ON();
    const call = `call-${++n}`;
    await defer(call);
    failReads = 1;
    noteCrisisRisk(call);
    await settled();
    expect(deferred()[0]?.data.status).toBe('cancelled');
    expect(lines('cancel_failed')).toEqual([{ outcome: 'cancel_failed', attempt: 1 }]);
    const again = `call-${++n}`;
    await defer(again);
    failReads = 2;
    expect(() => noteCrisisRisk(again)).not.toThrow();
    await settled();
    expect(lines('cancel_failed')).toHaveLength(3);
  });

  it('flag off: a crisis cancels nothing, the dial job checks nothing, and a call with no call id dials, as main', async () => {
    const call = `call-${++n}`;
    await defer(call);
    await defer('');
    noteCrisisRisk(call);
    await settled();
    expect(deferred().map((r) => r.data.status)).toEqual(['pending', 'pending']);
    vi.setSystemTime(AFTER);
    expect(await executeDueDeferredCalls()).toMatchObject({ placed: 2 });
    expect(lines('crisis_hold_at_dial')).toEqual([]);
  });
});

describe('CRISIS_DIAL_HOLD: a background call (call-executor)', () => {
  const job = (sessionId?: string) => ({
    userId: 'u-4187',
    sessionId,
    contactName: 'Aunt Pat',
    contactPhone: '+13035550142',
    objective: 'say happy birthday',
  });

  it('a crisis noted after it is queued but before it dials: no dial, nothing recorded', async () => {
    ON();
    const call = `call-${++n}`;
    const running = executeCall(job(call));
    noteCrisisRisk(call); // the same tick: the dial has not run yet
    expect(await running).toMatchObject({ success: false, status: 'failed' });
    expect(makeCall).not.toHaveBeenCalled();
    expect(captured).not.toHaveBeenCalled();
  });

  it('the control, no crisis: it dials once', async () => {
    ON();
    await executeCall(job(`call-${++n}`));
    expect(makeCall).toHaveBeenCalledTimes(1);
  });

  it('no call id: it never dials', async () => {
    ON();
    await executeCall(job(undefined));
    expect(makeCall).not.toHaveBeenCalled();
    expect(lines('no_origin_call')).toEqual([{ outcome: 'no_origin_call', at: 'background' }]);
  });

  it('flag off: the crisis call dials, as main', async () => {
    const call = `call-${++n}`;
    const running = executeCall(job(call));
    noteCrisisRisk(call);
    await running;
    expect(makeCall).toHaveBeenCalledTimes(1);
  });
});

describe('CRISIS_DIAL_HOLD: the deferral write, a claimed call, and a full table', () => {
  /** Risk noted on `call` this many ms after its deferral starts. */
  const noteAfter = async (call: string, ms: number) =>
    new Promise<void>((resolve) => {
      setTimeout(() => {
        noteCrisisRisk(call);
        resolve();
      }, ms);
    });
  const dialsAfterDue = async () => {
    vi.setSystemTime(AFTER);
    await executeDueDeferredCalls();
    return initiateCall.mock.calls.length;
  };

  it.each([0, 5, 20, 35])(
    'risk noted %i ms into a 40 ms deferral write: refused, its doc cancelled, 0 dials',
    async (ms) => {
      ON();
      slowWriteMs = 40;
      slowTxMs = 5;
      const call = `call-${++n}`;
      const deferring = defer(call);
      const noted = noteAfter(call, ms);
      const refused = await deferring.catch((e: Error) => e.message);
      expect([refused, onlyDeferral().status]).toEqual(['Call not placed', 'cancelled']); // cancelled before refused
      await noted;
      await settled();
      expect(await dialsAfterDue()).toBe(0);
      expect(lines('crisis_hold_at_dial')).toContainEqual({
        outcome: 'crisis_hold_at_dial',
        at: 'written',
        undone: true,
      });
    }
  );

  it.each([45, 80])(
    'risk noted %i ms in, after the write landed: the risk cancels it, 0 dials',
    async (ms) => {
      ON();
      slowWriteMs = 40;
      const call = `call-${++n}`;
      await defer(call);
      await noteAfter(call, ms - 40);
      await settled();
      expect(onlyDeferral().status).toBe('cancelled');
      expect(await dialsAfterDue()).toBe(0);
    }
  );

  it('both cancels of the written doc throw: still refused, the doc deleted, 0 dials', async () => {
    ON();
    slowWriteMs = 40;
    failTx = 2;
    const call = `call-${++n}`;
    const deferring = defer(call);
    const noted = noteAfter(call, 20);
    expect(await deferring.catch((e: Error) => e.message)).toBe('Call not placed');
    await noted;
    await settled();
    expect(deferred()).toHaveLength(0);
    expect(lines('cancel_failed')).toHaveLength(2);
    expect(lines('deleted')).toEqual([
      {
        outcome: 'deleted',
        deferral: expect.stringMatching(/^deferred_\d+_[a-z0-9]+$/),
        at: 'written',
      },
    ]);
    expect(await dialsAfterDue()).toBe(0);
  });

  it("the delete throws too: refused, and the dial job's own check holds it, 0 dials", async () => {
    ON();
    slowWriteMs = 40;
    failTx = 2;
    failDelete = true;
    const call = `call-${++n}`;
    const deferring = defer(call);
    const noted = noteAfter(call, 20);
    expect(await deferring.catch((e: Error) => e.message)).toBe('Call not placed');
    await noted;
    await settled();
    expect(onlyDeferral().status).toBe('pending'); // left behind, still dialable by status
    expect(lines('delete_failed')).toHaveLength(1);
    expect(await dialsAfterDue()).toBe(0);
    expect(onlyDeferral().status).toBe('cancelled');
    expect(lines('crisis_hold_at_dial')).toContainEqual({
      outcome: 'crisis_hold_at_dial',
      at: 'dial',
    });
  });

  it("the dial job's own cancel write fails: still 0 dials, the doc left claimed", async () => {
    ON();
    const call = `call-${++n}`;
    await defer(call);
    failReads = 2; // the cancel at risk time fails, and its retry
    noteCrisisRisk(call);
    await settled();
    expect(onlyDeferral().status).toBe('pending');
    failSets = 1;
    expect(await dialsAfterDue()).toBe(0);
    expect(onlyDeferral().status).toBe('placing'); // claimed, never dialed; never retried
    expect(lines('crisis_hold_at_dial')).toContainEqual(
      expect.objectContaining({ at: 'dial', write: 'failed' })
    );
  });

  it('the control: the same 40 ms write and no risk dials once', async () => {
    ON();
    slowWriteMs = 40;
    await defer(`call-${++n}`);
    expect(await dialsAfterDue()).toBe(1);
  });

  it('claimed by the dial job between the cancel read and its write: stays claimed, not cancelled', async () => {
    ON();
    const call = `call-${++n}`;
    await defer(call);
    afterQuery = () => {
      afterQuery = undefined;
      onlyDeferral().status = 'placing'; // the dial job's claim lands here
    };
    noteCrisisRisk(call);
    await settled();
    expect(onlyDeferral().status).toBe('placing');
    expect(Object.keys(onlyDeferral())).not.toContain('cancelledAt');
    expect(lines('crisis_hold_at_dial')).toEqual([
      { outcome: 'crisis_hold_at_dial', at: 'deferred', cancelled: 0 },
    ]);
  });

  it('claimed and ringing when the risk lands: the dial job keeps it, nothing marks it cancelled', async () => {
    ON();
    const call = `call-${++n}`;
    await defer(call);
    let whileRinging: unknown;
    initiateCall.mockImplementationOnce(async () => {
      noteCrisisRisk(call);
      await settled();
      whileRinging = onlyDeferral().status;
      return 'call_rang';
    });
    expect(await dialsAfterDue()).toBe(1);
    expect(whileRinging).toBe('placing');
    expect(onlyDeferral().status).toBe('placed');
  });

  it('a watch time that is not a time, or past the horizon: refused, nothing written, 0 dials', async () => {
    ON();
    const bad = [Number.NaN, Number.POSITIVE_INFINITY, NOW.getTime() + 72 * HOUR + 60_000];
    for (const until of bad) {
      expect(() => watchDeferral('u-4187', heldOn(`call-${++n}`), until)).toThrow('Call not placed'); // prettier-ignore
    }
    await expect(defer(`call-${++n}`, new Date(Number.NaN))).rejects.toThrow('Call not placed');
    expect(deferred()).toHaveLength(0);
    expect(lines('crisis_hold_bad_until')).toHaveLength(4);
    expect(Object.keys(lines('crisis_hold_bad_until')[0] ?? {})).toEqual(['outcome', 'watched']); // a count, no id
    await expect(defer(`call-${++n}`, later(48))).resolves.toBeDefined(); // two days out: watched
    vi.setSystemTime(new Date(later(48).getTime() + 60_000));
    expect(await executeDueDeferredCalls()).toMatchObject({ placed: 1 });
    expect(initiateCall).toHaveBeenCalledTimes(1);
  });

  it("one requester can't use up the room: their 33rd watched call is refused, another requester's is not", async () => {
    ON();
    // eslint-disable-next-line no-await-in-loop -- in order
    for (let i = 0; i < 32; i++) await deferAs('u-full-a', `call-full-${i}`);
    await expect(deferAs('u-full-a', 'call-full-32')).rejects.toThrow('Call not placed');
    expect(lines('crisis_hold_user_full')).toEqual([{ outcome: 'crisis_hold_user_full', watched: expect.any(Number) }]); // prettier-ignore
    await expect(deferAs('u-full-a', 'call-full-0')).resolves.toBeDefined(); // already watched
    await expect(deferAs('u-full-b', 'call-full-b')).resolves.toBeDefined();
    expect(deferred()).toHaveLength(34);
    noteCrisisRisk('call-full-0'); // both of its deferrals are still watched
    await settled();
    const cancelled = deferred().filter((r) => r.data.status === 'cancelled');
    expect(cancelled).toHaveLength(2);
    vi.setSystemTime(AFTER);
    expect(await executeDueDeferredCalls({ limit: 50 })).toMatchObject({ placed: 32 });
    expect(initiateCall).toHaveBeenCalledTimes(32); // 31 of A's, B's one; never the refused one
  });

  /**
   * The dial job places `origin`'s held call, and the orchestrator holds it again (still out of
   * hours), as on-behalf-call-orchestrator.ts does through holdForCallHours → deferCall.
   */
  const heldAgainAt = (userId: string, at: Date) =>
    initiateCall.mockImplementationOnce(async (request?: object) => {
      const call = { kind: 'on_behalf', request };
      return (await deferCall(userId, call as never, { ...decision, at } as never)).id;
    });
  /** A deferral made before this agent watched it (flag off then, or a restart since). */
  const unwatched = async (userId: string, origin: string) => {
    vi.stubEnv('CRISIS_DIAL_HOLD', 'off');
    await deferAs(userId, origin);
    ON();
  };

  it('requester at the cap: the dial job holding a call again is accepted and dials once; a new deferral is refused', async () => {
    await unwatched('u-again', 'call-again');
    // eslint-disable-next-line no-await-in-loop -- in order
    for (let i = 0; i < 32; i++) await deferAs('u-again', `call-again-${i}`, later(5));
    vi.setSystemTime(AFTER);
    heldAgainAt('u-again', later(3));
    expect(await executeDueDeferredCalls()).toMatchObject({ rescheduled: 1, failed: 0 });
    expect(lines('crisis_hold_user_full')).toEqual([]);
    expect(deferred().filter((r) => r.data.status === 'pending')).toHaveLength(33);
    await expect(deferAs('u-again', 'call-again-new', later(5))).rejects.toThrow('Call not placed');
    expect(lines('crisis_hold_user_full')).toHaveLength(1);
    vi.setSystemTime(new Date(later(3).getTime() + 60_000));
    expect(await executeDueDeferredCalls()).toMatchObject({ placed: 1, failed: 0 });
    await expect(initiateCall.mock.results[1]?.value).resolves.toBe('call_rang'); // the one ring
    expect(initiateCall).toHaveBeenCalledTimes(2);
  });

  it('the dial job holding a call again still has its watch time checked: a bad one is refused', async () => {
    await unwatched('u-again-bad', 'call-again-bad');
    vi.setSystemTime(AFTER);
    heldAgainAt('u-again-bad', new Date(Number.NaN));
    expect(await executeDueDeferredCalls()).toMatchObject({ rescheduled: 0, failed: 1 });
    expect(lines('crisis_hold_bad_until')).toHaveLength(1);
    expect(deferred().filter((r) => r.data.status === 'pending')).toHaveLength(0);
  });

  /**
   * 1024 deferrals from 64 requesters, due at `due`, written one ms apart from `start`. A deferral
   * id is its time plus 5 random characters: written in one frozen ms, two of 1024 shared an id in
   * about 1 run in 120, and the fake store kept one row for both (#4688).
   */
  const fillRoom = async (start: Date, due: Date): Promise<void> => {
    for (let i = 0; i < 1024; i++) {
      vi.setSystemTime(start.getTime() + i);
      // eslint-disable-next-line no-await-in-loop -- in order, so call-room-0 is the oldest; 64 requesters
      await deferAs(`u-room-${i % 64}`, `call-room-${i}`, due);
    }
  };

  // These two fill the module's table, which emptyWatches empties after every row. This one runs
  // 72 h on, past the time and late window of every call it could find watched.
  it('1024 calls watched: a new deferral is refused, none is dropped; past their time and late window they are let go', async () => {
    ON();
    const start = later(72);
    const due = new Date(start.getTime() + HOUR);
    await fillRoom(start, due);
    await expect(defer('call-room-new', due)).rejects.toThrow('Call not placed');
    expect(deferred()).toHaveLength(1024);
    expect(lines('crisis_hold_room_full')).toEqual([
      { outcome: 'crisis_hold_room_full', watched: 1024 },
    ]);
    noteCrisisRisk('call-room-0'); // the oldest is still watched
    await settled();
    expect(deferred()[0]?.data.status).toBe('cancelled');
    vi.setSystemTime(new Date(due.getTime() + 12 * HOUR - 60_000));
    noteCrisisRisk('call-room-1'); // a minute before its window ends: still watched
    await settled();
    expect(deferred()[1]?.data.status).toBe('cancelled');
    vi.setSystemTime(new Date(due.getTime() + 12 * HOUR + 60_000));
    await expect(defer('call-room-late', new Date(Date.now() + HOUR))).resolves.toBeDefined();
  });

  // 48 h after the row above, when every call it watched is past its time and late window.
  it('two deferrals drawing the same random part still get their own ids: 1024 written, 1024 rows', async () => {
    ON();
    const start = later(120);
    let draws = 0; // the 601st draw repeats the 1st
    const random = vi
      .spyOn(Math, 'random')
      .mockImplementation(() => (draws++ === 600 ? 1 : draws) / 4096 + 1e-9);
    try {
      await fillRoom(start, new Date(start.getTime() + HOUR));
    } finally {
      random.mockRestore();
    }
    const ids = deferred().map((r) => r.id);
    expect(new Set(ids.map((id) => id.split('_')[2])).size).toBe(1023); // the repeat was drawn
    expect(new Set(ids).size).toBe(1024);
    expect(ids).toHaveLength(1024);
  });
});
