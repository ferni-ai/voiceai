import { describe, expect, it, vi } from 'vitest';
import {
  asksToKeepNothing,
  EPHEMERAL_PREFIX,
  ephemeralSubjectFor,
  eraseEphemeralSubject,
  ephemeralIdentity,
  finishLeftoverCalls,
  ownerOf,
} from '../ephemeral-call.js';
import { namesNoAccount, isPersonAccountId } from '../../../utils/synthetic-user.js';

const { eraseUserRecord } = vi.hoisted(() => ({
  eraseUserRecord: vi.fn(async (_id: string) => undefined),
}));
vi.mock('../../../services/platform/erase-user-record.js', () => ({
  eraseUserRecord,
  findUserRecordRemnants: vi.fn(async () => []),
}));
vi.mock('../../../utils/firebase-admin-app.js', () => ({ getAdminFirestore: () => ({}) }));
const { moveCrisisRecordsToOwner } = vi.hoisted(() => ({
  moveCrisisRecordsToOwner: vi.fn(async () => 0),
}));
vi.mock('../../../services/platform/ephemeral-safety-records.js', () => ({
  moveCrisisRecordsToOwner,
}));
vi.mock('../../../services/identity/firebase-auth.js', () => ({ ensureFirebaseAdmin: () => true }));
const leftovers = vi.hoisted(() => ({
  markEphemeralCall: vi.fn(async () => undefined),
  staleEphemeralCalls: vi.fn(async () => ({ stale: [], unmarked: 0 })),
}));
vi.mock('../../../services/platform/ephemeral-leftovers.js', () => leftovers);

const signed = vi.hoisted(() => ({ value: true }));
vi.mock('../../../services/identity/signed-dispatch-identity.js', () => ({
  signedClaim: (m: Record<string, unknown>, keys: string[]) => {
    const v = keys.map((k) => m[k]).find((x) => typeof x === 'string' && x);
    return signed.value && typeof v === 'string' ? v : null;
  },
  trustedFirebaseUid: (m: Record<string, unknown>) =>
    signed.value && typeof m.firebase_uid === 'string' ? m.firebase_uid : null,
}));

const ASKS = JSON.stringify({ memory: 'none', userId: 'Abc123' });
const ON = { EPHEMERAL_CALL: 'on' };

function deps(left: string[] = []) {
  return {
    erase: vi.fn(async (_id: string) => undefined),
    remnants: vi.fn(async (_id: string) => left),
    sleep: vi.fn(async (_ms: number) => undefined),
    keep: vi.fn(async (_id: string, _owner: string) => 0),
  };
}

describe('asksToKeepNothing', () => {
  it('reads memory: "none" from the dispatch metadata', () => {
    expect(asksToKeepNothing(ASKS)).toBe(true);
  });

  it('asks for nothing on other values, missing or unreadable metadata', () => {
    expect(asksToKeepNothing(JSON.stringify({ memory: 'all' }))).toBe(false);
    expect(asksToKeepNothing(JSON.stringify({ userId: 'Abc123' }))).toBe(false);
    expect(asksToKeepNothing(undefined)).toBe(false);
    expect(asksToKeepNothing('{not json')).toBe(false);
    expect(asksToKeepNothing('"none"')).toBe(false);
  });
});

describe('ephemeralSubjectFor', () => {
  it('is null with the flag off, even when the call asks', () => {
    expect(ephemeralSubjectFor(ASKS, {})).toBeNull();
    expect(ephemeralSubjectFor(ASKS, { EPHEMERAL_CALL: 'off' })).toBeNull();
  });

  it('is null with the flag on when the call does not ask', () => {
    expect(ephemeralSubjectFor(JSON.stringify({ userId: 'Abc123' }), ON)).toBeNull();
  });

  it('mints a fresh throwaway subject per call, never the account', () => {
    const a = ephemeralSubjectFor(ASKS, ON);
    const b = ephemeralSubjectFor(ASKS, ON);
    expect(a?.startsWith(EPHEMERAL_PREFIX)).toBe(true);
    expect(a).not.toBe(b);
    expect(a).not.toContain('Abc123');
  });

  it('names no account, so account sweeps (outreach, scheduled calls) skip it', () => {
    const id = ephemeralSubjectFor(ASKS, ON)!;
    expect(namesNoAccount(id)).toBe(true);
    expect(isPersonAccountId(id)).toBe(false);
  });
});

describe('eraseEphemeralSubject', () => {
  it('refuses any id that is not a throwaway subject', async () => {
    const d = deps();
    await expect(eraseEphemeralSubject('Abc123', d)).rejects.toThrow(/not a throwaway/);
    await expect(eraseEphemeralSubject('anon:1', d)).rejects.toThrow(/not a throwaway/);
    expect(d.erase).not.toHaveBeenCalled();
  });

  it('waits, erases, waits, erases again, then checks what is left', async () => {
    const d = deps();
    const order: string[] = [];
    d.sleep.mockImplementation(async (ms: number) => void order.push(`wait ${ms}`));
    d.erase.mockImplementation(async () => void order.push('erase'));
    d.remnants.mockImplementation(async () => (order.push('check'), []));
    await expect(eraseEphemeralSubject('ephemeral:x', d)).resolves.toEqual([]);
    expect(order).toEqual(['wait 1000', 'erase', 'wait 8000', 'erase', 'check']);
  });

  it('returns the stores still holding the subject', async () => {
    await expect(eraseEphemeralSubject('ephemeral:x', deps(['users/{uid}']))).resolves.toEqual([
      'users/{uid}',
    ]);
  });
});

describe('ownerOf (safety mode)', () => {
  it('is the account a signed dispatch names', () => {
    signed.value = true;
    expect(ownerOf(ASKS)).toBe('Abc123');
    expect(ownerOf(JSON.stringify({ memory: 'none', firebase_uid: 'Fb1' }))).toBe('Fb1');
  });

  it('is null for an unsigned dispatch, an id naming no account, or bad metadata', () => {
    signed.value = false;
    expect(ownerOf(ASKS)).toBeNull();
    signed.value = true;
    expect(ownerOf(JSON.stringify({ userId: 'anon:1' }))).toBeNull();
    expect(ownerOf(JSON.stringify({ userId: 'ephemeral:1' }))).toBeNull();
    expect(ownerOf('{bad')).toBeNull();
    expect(ownerOf(undefined)).toBeNull();
  });
});

describe('eraseEphemeralSubject in safety mode', () => {
  it("moves crisis records to the owner's account before each erase", async () => {
    const d = deps();
    const order: string[] = [];
    d.keep.mockImplementation(
      async (_id: string, owner: string) => (order.push(`keep ${owner}`), 1)
    );
    d.erase.mockImplementation(async () => void order.push('erase'));
    await eraseEphemeralSubject('ephemeral:x', d, 'Abc123');
    expect(order).toEqual(['keep Abc123', 'erase', 'keep Abc123', 'erase']);
  });

  it('keeps nothing when no account owns the call', async () => {
    const d = deps();
    await eraseEphemeralSubject('ephemeral:x', d, null);
    expect(d.keep).not.toHaveBeenCalled();
    expect(d.erase).toHaveBeenCalledTimes(2);
  });

  it('erases nothing when the move fails, so a crisis record is never wiped', async () => {
    const d = deps();
    d.keep.mockRejectedValue(new Error('move failed'));
    await expect(eraseEphemeralSubject('ephemeral:x', d, 'Abc123')).rejects.toThrow('move failed');
    expect(d.erase).not.toHaveBeenCalled();
  });
});

describe('finishLeftoverCalls', () => {
  const stale = (list: Array<{ subject: string; owner: string | null }>, unmarked = 0) => ({
    mark: vi.fn(async () => undefined),
    stale: vi.fn(async () => ({ stale: list, unmarked })),
  });

  it('moves then erases each leftover, its own owner each, never the call itself', async () => {
    const d = deps();
    const order: string[] = [];
    d.keep.mockImplementation(
      async (id: string, owner: string) => (order.push(`keep ${id} ${owner}`), 1)
    );
    d.erase.mockImplementation(async (id: string) => void order.push(`erase ${id}`));
    const l = stale([
      { subject: 'ephemeral:mine', owner: 'Abc123' },
      { subject: 'ephemeral:old1', owner: 'Abc123' },
      { subject: 'ephemeral:old2', owner: null },
    ]);
    expect(await finishLeftoverCalls('ephemeral:mine', l, d)).toBe(2);
    expect(order).toEqual([
      'keep ephemeral:old1 Abc123',
      'erase ephemeral:old1',
      'erase ephemeral:old2',
    ]);
  });

  it('leaves a leftover whose move fails unerased, and still finishes the others', async () => {
    const d = deps();
    d.keep.mockRejectedValueOnce(new Error('move failed'));
    const l = stale([
      { subject: 'ephemeral:old1', owner: 'Abc123' },
      { subject: 'ephemeral:old2', owner: 'Abc123' },
    ]);
    expect(await finishLeftoverCalls('ephemeral:mine', l, d)).toBe(1);
    expect(d.erase.mock.calls.map(([id]) => id)).toEqual(['ephemeral:old2']);
  });

  it('finishes at most three in one call', async () => {
    const d = deps();
    const many = [1, 2, 3, 4, 5].map((n) => ({ subject: `ephemeral:old${n}`, owner: null }));
    expect(await finishLeftoverCalls('ephemeral:mine', stale(many), d)).toBe(3);
    expect(d.erase).toHaveBeenCalledTimes(3);
  });
});

describe('ephemeralIdentity', () => {
  it('registers the erase at shutdown, and a failed erase never throws into it', async () => {
    vi.useFakeTimers();
    signed.value = true;
    try {
      const callbacks: Array<() => Promise<void>> = [];
      const host = { addShutdownCallback: (cb: () => Promise<void>) => callbacks.push(cb) };
      const who = ephemeralIdentity(ASKS, host, ON);
      expect(who?.userId.startsWith(EPHEMERAL_PREFIX)).toBe(true);
      expect(callbacks).toHaveLength(1);
      expect(eraseUserRecord).not.toHaveBeenCalled();
      eraseUserRecord.mockRejectedValueOnce(new Error('unavailable'));
      const done = callbacks[0]!();
      await vi.runAllTimersAsync();
      await expect(done).resolves.toBeUndefined();
      expect(eraseUserRecord).toHaveBeenCalledWith(who?.userId);
      // Safety mode: the signed dispatch's account gets the call's crisis records first
      expect(moveCrisisRecordsToOwner).toHaveBeenCalledWith({}, who?.userId, 'Abc123');
      // marked at the start, with its owner, so a later call can finish it
      expect(leftovers.markEphemeralCall).toHaveBeenCalledWith(
        {},
        who?.userId,
        'Abc123',
        expect.any(Date)
      );
      // and the end of the call looks for older leftovers
      expect(leftovers.staleEphemeralCalls).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('is null, registering nothing, with the flag off or no job', () => {
    const callbacks: Array<() => Promise<void>> = [];
    const host = { addShutdownCallback: (cb: () => Promise<void>) => callbacks.push(cb) };
    expect(ephemeralIdentity(ASKS, host, {})).toBeNull();
    expect(ephemeralIdentity(ASKS, undefined, ON)).toBeNull();
    expect(callbacks).toHaveLength(0);
  });
});
